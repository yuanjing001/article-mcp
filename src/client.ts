import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { McpConfig } from "./config.js";

const SESSION_FILE = join(homedir(), ".yuanjing-mcp-session.json");

export interface ArticleInput {
  title: string;
  content: string;
  summary?: string;
  coverImage?: string;
  author?: string;
  isReprint?: number;
  sourceUrl?: string;
  category?: string;
  tags?: string[];
  difficulty?: number;
  readTime?: number;
  isFeatured?: number;
}

export interface ArticleRecord {
  id: number;
  title: string;
  [key: string]: unknown;
}

export class YuanjingError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
    this.name = "YuanjingError";
  }
}

function normalizeCookie(cookie?: string): string | undefined {
  if (!cookie) return undefined;
  const value = cookie.includes("=") ? cookie : `JSESSIONID=${cookie}`;
  return value.trim();
}

/**
 * 后端基于 Session 鉴权，所有写接口都要求携带 JSESSIONID。
 * 登录接口依赖图形验证码，无法自动化，因此优先复用用户在浏览器已有的会话。
 */
export class YuanjingClient {
  private sessionCookie?: string;

  constructor(private readonly config: McpConfig) {
    // 显式配置的会话优先于自动持久化的旧会话，避免过期 Cookie 覆盖新配置
    this.sessionCookie = normalizeCookie(config.sessionCookie) ?? normalizeCookie(this.readPersistedSession());
  }

  private readPersistedSession(): string | undefined {
    if (!existsSync(SESSION_FILE)) return undefined;
    try {
      const data = JSON.parse(readFileSync(SESSION_FILE, "utf8")) as { sessionCookie?: string };
      return data.sessionCookie;
    } catch {
      return undefined;
    }
  }

  private persistSession(cookie: string): void {
    try {
      writeFileSync(SESSION_FILE, JSON.stringify({ sessionCookie: cookie }, null, 2), { mode: 0o600 });
    } catch {
      // 落盘失败不影响本次会话使用
    }
  }

  hasSession(): boolean {
    return Boolean(this.sessionCookie);
  }

  setSessionCookie(cookie: string): void {
    const normalized = normalizeCookie(cookie);
    if (!normalized) throw new YuanjingError("会话 Cookie 不能为空");
    this.sessionCookie = normalized;
    this.persistSession(normalized);
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...(this.sessionCookie ? { Cookie: this.sessionCookie } : {}),
      ...extra,
    };
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const url = `${this.config.apiBase}${path}`;
    let response: Response;

    try {
      response = await fetch(url, {
        method,
        headers: this.buildHeaders(),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      throw new YuanjingError(`无法连接远境服务 ${url}：${(error as Error).message}`);
    }

    const text = await response.text();
    let payload: any;
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      throw new YuanjingError(`服务返回非 JSON 内容（HTTP ${response.status}）：${text.slice(0, 200)}`);
    }

    if (payload?.code !== 0) {
      throw new YuanjingError(payload?.message || `请求失败（HTTP ${response.status}）`, payload?.code);
    }

    return payload.data as T;
  }

  private extractSessionCookie(response: Response): string | undefined {
    const raw = response.headers.getSetCookie?.() ?? [];
    for (const item of raw) {
      if (item.startsWith("JSESSIONID=")) {
        return item.split(";")[0];
      }
    }
    return undefined;
  }

  /** 校验当前会话是否有效 */
  async whoami(): Promise<{ id: number; userName: string; userRole: string }> {
    const user = await this.request<any>("GET", "/user/get/login");
    if (!user?.id) throw new YuanjingError("会话无效，请重新配置 YUANJING_SESSION_COOKIE");
    return { id: user.id, userName: user.userName, userRole: user.userRole };
  }

  /** 登录：需要图形验证码，captchaId/captchaCode 由用户在站点登录页获取 */
  async login(userAccount: string, userPassword: string, captchaId: string, captchaCode: string): Promise<unknown> {
    const url = `${this.config.apiBase}/user/login`;
    const response = await fetch(url, {
      method: "POST",
      headers: this.buildHeaders(),
      body: JSON.stringify({ userAccount, userPassword, captchaId, captchaCode }),
    });

    // Response.json() 的返回类型是 unknown，需收窄后才能读取业务字段
    const payload = (await response.json()) as { code?: number; message?: string; data?: unknown };
    if (payload?.code !== 0) {
      throw new YuanjingError(payload?.message || "登录失败", payload?.code);
    }

    // 仅在登录成功后写入会话，避免把失败响应的 JSESSIONID 落盘导致后续请求持续未登录
    const cookie = this.extractSessionCookie(response);
    if (!cookie) {
      throw new YuanjingError("登录成功但未获取到会话 Cookie，请检查服务端是否下发 JSESSIONID");
    }
    this.sessionCookie = cookie;
    this.persistSession(cookie);

    return payload.data;
  }

  async logout(): Promise<boolean> {
    const result = await this.request<boolean>("POST", "/user/logout");
    this.sessionCookie = undefined;
    try {
      writeFileSync(SESSION_FILE, JSON.stringify({}), { mode: 0o600 });
    } catch {
      // 忽略
    }
    return result;
  }

  /** 中文按 350 字/分钟估算阅读时长 */
  private static estimateReadTime(content: string): number {
    return Math.max(1, Math.ceil(content.length / 350));
  }

  private static toPayload(input: ArticleInput, includeSummary: boolean): Record<string, unknown> {
    const payload: Record<string, unknown> = {};
    // 仅写入显式传入的字段；MyBatis-Plus 的 updateById 会忽略 null，未传字段保持原值
    if (input.title !== undefined) payload.title = input.title;
    if (input.content !== undefined) payload.content = input.content;

    if (includeSummary && input.summary) payload.summary = input.summary;
    if (input.coverImage) payload.coverImage = input.coverImage;
    if (input.author) payload.author = input.author;
    if (input.sourceUrl) payload.sourceUrl = input.sourceUrl;
    if (input.category) payload.category = input.category;
    // 博客前端按逗号切分渲染标签（见 blog/index.tsx），此处必须发逗号拼接字符串
    if (input.tags?.length) payload.tags = input.tags.join(",");
    if (input.difficulty !== undefined) payload.difficulty = input.difficulty;
    if (input.isReprint !== undefined) payload.isReprint = input.isReprint;
    if (input.isFeatured !== undefined) payload.isFeatured = input.isFeatured;

    if (input.readTime !== undefined) {
      payload.readTime = input.readTime;
    } else if (input.content) {
      payload.readTime = YuanjingClient.estimateReadTime(input.content);
    }

    return payload;
  }

  async publishArticle(input: ArticleInput): Promise<number> {
    return this.request<number>("POST", "/daily-articles", YuanjingClient.toPayload(input, false));
  }

  async updateArticle(id: number, input: Partial<ArticleInput>): Promise<boolean> {
    return this.request<boolean>("PUT", `/daily-articles/${id}`, YuanjingClient.toPayload(input as ArticleInput, true));
  }

  async deleteArticle(id: number): Promise<boolean> {
    return this.request<boolean>("DELETE", `/daily-articles/${id}`);
  }

  async getArticle(id: number): Promise<ArticleRecord> {
    return this.request<ArticleRecord>("GET", `/daily-articles/${id}`);
  }

  async listMyArticles(current = 1, pageSize = 10): Promise<{ records: ArticleRecord[]; total: number }> {
    const page = await this.request<any>("GET", `/daily-articles/me/page?current=${current}&pageSize=${pageSize}`);
    return { records: page?.records ?? [], total: page?.total ?? 0 };
  }

  async searchArticles(searchText: string, current = 1, pageSize = 10): Promise<{ records: ArticleRecord[]; total: number }> {
    const page = await this.request<any>(
      "GET",
      `/daily-articles/search?searchText=${encodeURIComponent(searchText)}&current=${current}&pageSize=${pageSize}`,
    );
    return { records: page?.records ?? [], total: page?.total ?? 0 };
  }

  async hotTags(limit = 10): Promise<string[]> {
    return this.request<string[]>("GET", `/daily-articles/tags/hot?limit=${limit}`);
  }

  articleUrl(id: number): string {
    return `${this.config.webBase}/blog/${id}`;
  }
}
