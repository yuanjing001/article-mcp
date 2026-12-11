#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadConfig } from "./config.js";
import { YuanjingClient, YuanjingError, type ArticleInput } from "./client.js";

const config = loadConfig();
const client = new YuanjingClient(config);

const server = new McpServer(
  { name: "yuanjing-article", version: "1.0.0" },
  {
    capabilities: { tools: {} },
    instructions: [
      "远境学城博客发布工具集。写完文章后调用 yuanjing_publish_article 即可发布到平台博客（/blog/{id}）。",
      "发布前请确认已配置会话（YUANJING_SESSION_COOKIE），否则会返回未登录错误。",
      "summary 留空时平台会自动用 AI 生成摘要；readTime 留空时按字数自动估算。",
      "category 只能取枚举值：fe 前端 / rd 后端 / ai-tech AI技术 / ai-version AI视野 / nt 非技术。",
      "difficulty 取值：0 入门 / 1 初级 / 2 中级 / 3 高级。",
    ].join("\n"),
  },
);

function text(value: unknown) {
  return { content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

function fail(error: unknown) {
  const message = error instanceof YuanjingError ? error.message : (error as Error)?.message ?? String(error);
  const hint =
    error instanceof YuanjingError && error.code === 40100
      ? "\n\n提示：会话已失效，请重新获取浏览器中的 JSESSIONID 并更新 YUANJING_SESSION_COOKIE。"
      : "";
  return { content: [{ type: "text" as const, text: `失败：${message}${hint}` }], isError: true };
}

const articleInputShape = {
  title: z.string().min(1).describe("文章标题"),
  content: z.string().min(1).describe("文章正文，支持 Markdown"),
  summary: z.string().optional().describe("摘要，留空则由平台 AI 自动生成"),
  coverImage: z.string().optional().describe("封面图 URL"),
  author: z.string().optional().describe("作者名，留空则取当前登录用户"),
  category: z
    .enum(["fe", "rd", "ai-tech", "ai-version", "nt"])
    .optional()
    .describe("分类：fe 前端 / rd 后端 / ai-tech AI技术 / ai-version AI视野 / nt 非技术"),
  tags: z.array(z.string()).optional().describe("标签数组，如 [\"AI\", \"效率\"]，平台内部以逗号拼接存储"),
  difficulty: z.number().int().min(0).max(3).optional().describe("难度：0 入门 / 1 初级 / 2 中级 / 3 高级"),
  readTime: z.number().int().min(1).optional().describe("预计阅读分钟数，留空自动估算"),
  isFeatured: z.number().int().min(0).max(1).optional().describe("是否精品文章：0 否 / 1 是"),
  sourceUrl: z.string().optional().describe("原文链接，转载时填写"),
  isReprint: z.number().int().min(0).max(1).optional().describe("是否转载：0 否 / 1 是"),
};

function toInput(args: Record<string, unknown>): ArticleInput {
  return args as unknown as ArticleInput;
}

server.tool(
  "yuanjing_publish_article",
  "将 AI 写好的博客文章发布到远境学城博客板块，返回文章 ID 与访问链接。",
  articleInputShape,
  async (args) => {
    try {
      const id = await client.publishArticle(toInput(args));
      return text({ success: true, id, url: client.articleUrl(id), message: `文章《${args.title}》发布成功，ID=${id}` });
    } catch (error) {
      return fail(error);
    }
  },
);

const articlePatchShape = {
  title: articleInputShape.title.optional(),
  content: articleInputShape.content.optional(),
  summary: articleInputShape.summary,
  coverImage: articleInputShape.coverImage,
  author: articleInputShape.author,
  category: articleInputShape.category,
  tags: articleInputShape.tags,
  difficulty: articleInputShape.difficulty,
  readTime: articleInputShape.readTime,
  isFeatured: articleInputShape.isFeatured,
  sourceUrl: articleInputShape.sourceUrl,
  isReprint: articleInputShape.isReprint,
};

server.tool(
  "yuanjing_update_article",
  "更新已发布的文章，仅传入需要修改的字段，其余保持原值。",
  { id: z.number().int().positive().describe("文章 ID"), ...articlePatchShape },
  async ({ id, ...rest }) => {
    try {
      const ok = await client.updateArticle(id, rest as unknown as ArticleInput);
      return text({ success: ok, id, url: client.articleUrl(id) });
    } catch (error) {
      return fail(error);
    }
  },
);

server.tool("yuanjing_delete_article", "删除已发布的文章。", { id: z.number().int().positive().describe("文章 ID") }, async ({ id }) => {
  try {
    const ok = await client.deleteArticle(id);
    return text({ success: ok, id });
  } catch (error) {
    return fail(error);
  }
});

server.tool(
  "yuanjing_get_article",
  "按 ID 获取文章详情。",
  { id: z.number().int().positive().describe("文章 ID") },
  async ({ id }) => {
    try {
      return text(await client.getArticle(id));
    } catch (error) {
      return fail(error);
    }
  },
);

server.tool(
  "yuanjing_list_my_articles",
  "分页查询当前登录用户发布的文章。",
  { current: z.number().int().min(1).default(1), pageSize: z.number().int().min(1).max(20).default(10) },
  async ({ current, pageSize }) => {
    try {
      const page = await client.listMyArticles(current, pageSize);
      return text({
        total: page.total,
        records: page.records.map((item) => ({ id: item.id, title: item.title, url: client.articleUrl(item.id) })),
      });
    } catch (error) {
      return fail(error);
    }
  },
);

server.tool(
  "yuanjing_search_articles",
  "在平台内搜索文章（全文检索）。",
  { searchText: z.string().min(1).describe("搜索关键词"), current: z.number().int().min(1).default(1), pageSize: z.number().int().min(1).max(20).default(10) },
  async ({ searchText, current, pageSize }) => {
    try {
      const page = await client.searchArticles(searchText, current, pageSize);
      return text({
        total: page.total,
        records: page.records.map((item) => ({ id: item.id, title: item.title, url: client.articleUrl(item.id) })),
      });
    } catch (error) {
      return fail(error);
    }
  },
);

server.tool("yuanjing_hot_tags", "获取平台热门标签，便于给文章选择合适的标签。", { limit: z.number().int().min(1).max(50).default(10) }, async ({ limit }) => {
  try {
    return text(await client.hotTags(limit));
  } catch (error) {
    return fail(error);
  }
});

server.tool("yuanjing_whoami", "校验登录状态并返回当前用户信息。", {}, async () => {
  try {
    return text(await client.whoami());
  } catch (error) {
    return fail(error);
  }
});

server.tool(
  "yuanjing_login",
  "使用账号密码登录平台（需要图形验证码）。优先直接配置 YUANJING_SESSION_COOKIE，此工具仅作备用。",
  {
    userAccount: z.string().describe("账号 / 手机号 / 邮箱"),
    userPassword: z.string().describe("密码"),
    captchaId: z.string().describe("验证码 ID，由 GET /api/user/captcha/generate 返回"),
    captchaCode: z.string().describe("验证码明文"),
  },
  async ({ userAccount, userPassword, captchaId, captchaCode }) => {
    try {
      const user = await client.login(userAccount, userPassword, captchaId, captchaCode);
      return text({ success: true, user });
    } catch (error) {
      return fail(error);
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
