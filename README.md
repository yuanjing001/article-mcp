# 个人博客文章发布 MCP

让 Claude、Trae 等 AI 工具在写完文章后，一句话直接发布到个人博客（前台 `/blog/{id}`）。

对应博客文章接口（前缀 `/api/daily-articles`），发布后的索引、摘要等处理由博客后端负责。

## 工具列表

| 工具 | 说明 |
|------|------|
| `blog_publish_article` | 发布博客文章，返回文章 ID 与访问链接 |
| `blog_update_article` | 增量更新已发布文章（仅传要改的字段） |
| `blog_delete_article` | 删除文章 |
| `blog_get_article` | 查看文章详情 |
| `blog_list_my_articles` | 分页查看我发布的文章 |
| `blog_search_articles` | 全文搜索文章 |
| `blog_hot_tags` | 获取热门标签 |
| `blog_whoami` | 校验登录状态 |
| `blog_login` | 账号密码登录（需图形验证码，备用） |

## 字段约束（务必遵守，否则前台显示异常）

| 字段 | 取值 |
|------|------|
| `category` | 枚举：`fe` 前端 / `rd` 后端 / `ai-tech` AI技术 / `ai-version` AI视野 / `nt` 非技术 |
| `difficulty` | `0` 入门 / `1` 初级 / `2` 中级 / `3` 高级 |
| `tags` | 传数组即可，MCP 会按前台要求转成逗号拼接字符串存储 |
| `summary` | 留空则由博客后端自动生成 |
| `readTime` | 留空则按字数自动估算 |

> `tags` 必须存成逗号分隔：博客列表页与编辑器都是按 `,` 切分渲染的，
> 若存成 JSON 数组 `["a","b"]`，前台会把 `["a"` 和 `"b"]` 当成两个标签显示。

## 安装

```bash
cd article-mcp
npm install
npm run build
```

## 配置会话

后端基于 Session（`JSESSIONID`）鉴权，且登录接口带图形验证码，无法自动化。
最省事的做法：浏览器登录博客后端后，DevTools → Application → Cookies → 复制 `JSESSIONID` 的值。

环境变量（推荐，写在 MCP 客户端配置里）：

```bash
export BLOG_API_BASE=http://localhost:8101/api   # 后端地址，默认即此值
export BLOG_WEB_BASE=http://localhost:3000       # 前端地址，用于拼文章链接
export BLOG_SESSION_COOKIE='JSESSIONID=你的值'
```

也支持配置文件 `~/.blog-mcp.json`：

```json
{
  "apiBase": "http://localhost:8101/api",
  "webBase": "http://localhost:3000",
  "sessionCookie": "JSESSIONID=你的值"
}
```

登录成功后会自动写入 `~/.blog-mcp-session.json`（权限 600）复用会话。

## 接入 Claude Desktop

```json
{
  "mcpServers": {
    "personal-blog": {
      "command": "node",
      "args": ["/absolute/path/to/article-mcp/dist/index.js"],
      "env": {
        "BLOG_API_BASE": "http://localhost:8101/api",
        "BLOG_WEB_BASE": "http://localhost:3000",
        "BLOG_SESSION_COOKIE": "JSESSIONID=你的值"
      }
    }
  }
}
```

写入 `~/Library/Application Support/Claude/claude_desktop_config.json`。

## 接入 Trae

Trae 的 MCP 配置格式与 Claude Desktop 一致，在「MCP → 添加服务器」中填入同样的
`command` / `args` / `env` 即可。

### 项目级 MCP（推荐）

在**项目根目录**下创建 `.trae/mcp.json`，该配置仅在这个项目内生效：

```json
{
  "mcpServers": {
    "personal-blog": {
      "command": "node",
      "args": ["${workspaceFolder}/dist/index.js"],
      "env": {
        "BLOG_API_BASE": "YOUR_API_BASE",
        "BLOG_WEB_BASE": "YOUR_WEB_BASE",
        "START_MCP_TIMEOUT_MS": "60000",
        "RUN_MCP_TIMEOUT_MS": "60000"
      }
    }
  }
}
```

`${workspaceFolder}` 会被替换为项目根目录的绝对路径，用于引用项目内的 `dist/index.js`。

> ⚠️ 需要先在 Trae 中开启：**设置 → MCP → 打开「项目级 MCP」开关**。
> 该开关默认关闭，配置文件写好了也不会生效。

### 全局 MCP

若希望所有项目都能用，把上面的配置写入 `~/Library/Application Support/Trae/User/mcp.json`。

## 配置会话

两种方式二选一：

**方式一：`~/.blog-mcp.json`（推荐，不入库）**

```json
{
  "apiBase": "YOUR_API_BASE",
  "webBase": "YOUR_WEB_BASE",
  "sessionCookie": "JSESSIONID=你的值"
}
```

模板见 [.blog-mcp.json.example](.blog-mcp.json.example)。该文件在 `~/.blog-mcp.json`，
不在项目里，不会被提交到仓库。

**方式二：写进 `.trae/mcp.json` 的 `env`**

```json
"env": {
  "BLOG_API_BASE": "YOUR_API_BASE",
  "BLOG_WEB_BASE": "YOUR_WEB_BASE",
  "BLOG_SESSION_COOKIE": "JSESSIONID=你的值"
}
```

> 项目级 MCP 配置文件可能被提交进 Git，**不建议**在 `env` 里放会话 Cookie，优先用方式一。

## 使用示例

```
把刚才写的这篇《远程办公三年复盘》发布到博客，分类选「非技术」，
标签用 [远程办公, 效率]，难度中级。
```

标题、正文由 AI 提供，其余字段（摘要、阅读时长）可留空由博客后端自动处理。

## 博客接口对应

| MCP 工具 | 后端接口 |
|----------|----------|
| publish | `POST /api/daily-articles` |
| update | `PUT /api/daily-articles/{id}` |
| delete | `DELETE /api/daily-articles/{id}` |
| get | `GET /api/daily-articles/{id}` |
| list_my | `GET /api/daily-articles/me/page` |
| search | `GET /api/daily-articles/search` |
| hot_tags | `GET /api/daily-articles/tags/hot` |

博客后端可负责索引、摘要等发布后的处理，MCP 无需额外实现。

> 注意：`summary` 仅更新接口（`PUT`）接受，创建接口（`POST`）的请求体 DTO 里没有该字段，
> 留空即可由博客后端生成。这是后端接口约束，非 MCP 限制。
