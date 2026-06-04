# sub-web-shortlink-worker-d1

为 [sub-web-modify](https://github.com/cmliu/sub-web-modify) 提供的 MyURLs 兼容短链接服务，基于 Cloudflare Workers + Hono + D1。

设计理念延续自 [shorturl-worker-d1](https://github.com/RATING3PRO/shorturl-worker-d1)：无服务器、易部署、自带管理面板，并扩展了与 sub-web-modify 前端兼容的 `/short` 端点。

## 功能特性

- **sub-web-modify 兼容**：`/short` 接口兼容 MyURLs 协议（FormData + base64 + `shortKey`），sub-web-modify 前端可直接对接。
- **公共生成页**：`/c` 提供 Web 端短链生成（可选 Turnstile 防滥用）。
- **管理面板**：`/a` 登录后可创建/暂停/禁用/删除短链，搜索分页，访问统计。
- **跳转保护**：可选 5 秒中转页（interstitial），暂停状态返回维护页。
- **过期时间**：每条短链可设置过期时间，过期自动失效。
- **安全机制**：管理密码 + JWT 会话；可启用 2FA（TOTP）。
- **Telegram 通知**：创建、登录、更新/删除事件可推送到 TG。
- **CORS**：`/short` 默认 `*`，可通过 `ALLOWED_ORIGINS` 收紧。

## 前端调用约定（sub-web-modify）

`src/views/Subconverter.vue` 中的 `makeShortUrl()` 调用如下：

```text
POST {ShortUrlBackend}/short
Content-Type: multipart/form-data

longUrl  = btoa(originalUrl)     // 必填：标准 base64
shortKey = "custom-suffix"       // 可选：自定义短码

返回：
{ "Code": 1, "Message": "", "ShortUrl": "https://your-worker/abc123" }
失败：
{ "Code": 0, "Message": "...原因...", "ShortUrl": "" }
```

部署后将 sub-web-modify 的 `.env`：

```dotenv
VUE_APP_MYURLS_DEFAULT_BACKEND = "https://your-worker-host"
```

或在前端「短链选择」里手动输入 `https://your-worker-host/short`。

## 部署步骤

### 1. 安装依赖

```bash
npm install
```

### 2. 创建并绑定 D1 数据库

在 Cloudflare Dashboard → **Workers & Pages** → **D1**：

1. 新建数据库，命名如 `sub-web-shortlink-db`。
2. 进入 Worker → **Settings** → **Bindings** → **D1**，添加绑定：
   - 变量名：`DB`
   - 数据库：选择刚创建的 `sub-web-shortlink-db`

### 3. 初始化数据表

打开 D1 控制台 → **Console**，执行 [`schema.sql`](./schema.sql) 中的语句：

```sql
DROP TABLE IF EXISTS links;
CREATE TABLE links (
    slug TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER,
    status TEXT DEFAULT 'active',
    interstitial INTEGER DEFAULT 0,
    visit_count INTEGER DEFAULT 0,
    creator_ip TEXT,
    source TEXT
);
CREATE INDEX IF NOT EXISTS idx_expires_at ON links(expires_at);
CREATE INDEX IF NOT EXISTS idx_created_at ON links(created_at);

CREATE TABLE IF NOT EXISTS config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    tg_notify_create INTEGER DEFAULT 0,
    tg_notify_login INTEGER DEFAULT 0,
    tg_notify_update INTEGER DEFAULT 0,
    admin_2fa_secret TEXT,
    admin_2fa_enabled INTEGER DEFAULT 0
);
INSERT OR IGNORE INTO config (id, tg_notify_create, tg_notify_login, tg_notify_update) VALUES (1, 0, 0, 0);
```

### 4. 配置环境变量

Worker → **Settings** → **Variables**：

**Variables**

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `ROOT_REDIRECT` | 否 | 访问 `/` 时跳转的地址，默认指向项目仓库 |
| `FALLBACK_URL` | 否 | 短码不存在/已过期/已禁用 时跳转的兜底地址 |
| `TURNSTILE_SITE_KEY` | 否 | 启用 `/c` 页 Turnstile 验证时填写 |
| `ALLOW_PUBLIC_API` | 否 | `1`（默认）允许任何来源调用 `/short`；其他值需 `X-API-Key` |
| `ALLOWED_ORIGINS` | 否 | `/short` 的 CORS 允许源，默认 `*`，多个用逗号分隔 |

**Secrets**

| 密钥 | 必填 | 说明 |
| --- | --- | --- |
| `ADMIN_PASSWORD` | 是 | 管理员登录密码（同时用作 JWT 签名） |
| `TURNSTILE_SECRET_KEY` | 否 | 配合 `TURNSTILE_SITE_KEY` 使用 |
| `API_KEY` | 否 | `ALLOW_PUBLIC_API` 非 `1` 时校验 `X-API-Key` |
| `TG_BOT_TOKEN` | 否 | Telegram Bot Token |
| `TG_CHAT_ID` | 否 | 接收通知的 Chat ID |

### 5. 部署

```bash
npm run deploy
```

## 路由说明

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/` | 跳转到 `ROOT_REDIRECT` |
| GET | `/c` | 公共生成页（Turnstile） |
| GET | `/a` | 管理面板 |
| GET | `/:slug` | 短链跳转 |
| POST | `/short` | **sub-web-modify 兼容 API** |
| POST | `/api/create` | `/c` 页面创建接口 |
| POST | `/api/admin/login` | 管理登录 |
| GET | `/api/admin/links` | 列表（带搜索、分页） |
| POST | `/api/admin/create` | 管理员创建短链 |
| POST | `/api/admin/update` | 修改状态/中转页 |
| POST | `/api/admin/delete` | 删除短链 |
| GET | `/api/admin/config` | 读取配置 |
| POST | `/api/admin/config` | 更新通知配置 |
| POST | `/api/admin/test-tg` | 测试 TG 通知 |
| POST | `/api/admin/2fa/setup` | 生成 2FA 密钥 |
| POST | `/api/admin/2fa/enable` | 启用 2FA |
| POST | `/api/admin/2fa/disable` | 关闭 2FA |

## 与 sub-web-modify 集成示例

修改 sub-web-modify 项目的 `.env`：

```dotenv
VUE_APP_MYURLS_DEFAULT_BACKEND = "https://shortlink.your-domain.com"
```

或在前端「短链选择」下拉框中输入：

```text
https://shortlink.your-domain.com/short
```

生成长链 → 点击「生成短链接」即可调用本服务。

## 鸣谢

- [sub-web-modify](https://github.com/cmliu/sub-web-modify) — 订阅转换前端
- [shorturl-worker-d1](https://github.com/RATING3PRO/shorturl-worker-d1) — 设计参考
- [Hono](https://hono.dev/) — 轻量 Web 框架

## 协议

MIT
