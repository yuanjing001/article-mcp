import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface McpConfig {
  /** 后端 API 根地址，含 context-path /api */
  apiBase: string;
  /** 前端站点地址，用于拼接文章可访问链接 */
  webBase: string;
  /** 会话 Cookie 值（形如 JSESSIONID=xxx），优先级低于环境变量 */
  sessionCookie?: string;
  /** 登录账号，可选，配合 blog_login 使用 */
  username?: string;
  password?: string;
}

// dist/ 位于 <MCP根目录>/dist，故上一级即项目根
const MCP_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const CONFIG_PATHS = [
  join(homedir(), ".blog-mcp.json"),
  join(MCP_ROOT, ".blog-mcp.json"),
  join(process.cwd(), ".blog-mcp.json"),
];

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function loadConfigFile(): Partial<McpConfig> {
  // 合并所有存在的配置文件：靠前的路径优先级更高
  let merged: Partial<McpConfig> = {};
  for (const path of CONFIG_PATHS) {
    if (!existsSync(path)) continue;
    try {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<McpConfig>;
      merged = { ...parsed, ...merged };
    } catch {
      // 配置文件损坏时忽略，回退到其他来源
    }
  }
  return merged;
}

export function loadConfig(): McpConfig {
  const file = loadConfigFile();
  const env = process.env;

  const apiBase = env.BLOG_API_BASE || file.apiBase || "http://localhost:8101/api";
  const webBase = env.BLOG_WEB_BASE || file.webBase || "http://localhost:3000";

  return {
    apiBase: stripTrailingSlash(apiBase),
    webBase: stripTrailingSlash(webBase),
    sessionCookie: env.BLOG_SESSION_COOKIE || file.sessionCookie,
    username: env.BLOG_USERNAME || file.username,
    password: env.BLOG_PASSWORD || file.password,
  };
}
