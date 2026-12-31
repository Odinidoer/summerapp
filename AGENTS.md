# AGENTS.md · 夏日小站安全与开发须知

本文件记录本项目的安全基线、已验证的审计结论和容易踩的运维点。**任何后续改动（包括 AI 生成的补丁）都不得降低这里的安全约束**。README 中「开发模式与热重载」「接口一览的鉴权列」等段落已过时，以本文件和实际代码为准。

## 1. 部署形态（现状，勿改回去）

- 入口只有 80 端口（`docker-compose.yml` 里 frontend 映射 `80:80`），Docker 直接对外，不再经宿主机 nginx。
- `frontend` 使用 `Dockerfile` 的 **`prod` 阶段**：`vite build` 产物交给 nginx（`frontend/nginx.conf`）托管并反代 `/api`、`/uploads` 到 `http://backend:8000`。
- `backend` 仍是 `uvicorn --reload`（源码挂载热重载），只绑定 `127.0.0.1:8000`，不对外。
- `db`（PostgreSQL 16）不映射任何宿主机端口，仅 Docker 内网可达。
- 前端改代码后必须重建：`docker compose up -d --build frontend`（没有 HMR 了）。

## 2. 安全红线（硬性）

1. **禁止把前端切回 vite dev server 暴露到公网**。`docker-compose.yml` 中 frontend 的 `target` 只能是 `prod`，端口只能是 `80:80`，且不得再挂载源码目录。dev server 会把 `/src/**`、`/package.json`、`/node_modules/.vite/deps/_metadata.json`、`vite.config.js` 直接对外。本地开发可以 `npm run dev`，但只允许听本机 / 内网。
2. **密钥只存在于 `.env`**（已被 `.gitignore`，历史上从未被提交，`git log --all -- .env` 为空）。不得把 `JWT_SECRET`、`POSTGRES_PASSWORD`、`ADMIN_PASSWORD`、`FEISHU_APP_SECRET` 写进代码、README、日志、响应、前端产物或 git 提交；`.env.example` 只放占位值。宿主机上 `.env` 保持 `600` 权限（不要 `664`，否则同机其他用户可读）。
3. **轮换 `JWT_SECRET` 等于踢出全部登录**（`docker compose up -d backend` 后所有旧 token 立即 401，已验证）。`JWT_SECRET` 必须是随机长串（当前 64 位 hex）。不要依赖 `docker-compose.yml` 里的 `please-change-this-secret` 默认值。
4. **所有 `/api` 业务接口必须鉴权**。`posts.py` 和 `genealogy.py` 的 `public_router`、`admin_router` 都在 `APIRouter(..., dependencies=[Depends(get_current_user)])` 上挂了鉴权；新增路由不得去掉这个依赖，也不要新增"公开"的查询/上传接口。全站策略是"未登录全部内容不可见"。
5. **匿名可访问的接口只有这些**（改动时保持最小）：
   - `POST /api/auth/login`（只校验用户名并生成 60 秒有效的登录请求）
   - `GET /api/auth/feishu/status/{request_id}`（凭不可猜的 `request_id`，60 秒过期）
   - `GET /api/auth/feishu/action?token=...&action=...`（飞书卡片按钮，凭一次性 `action_token`）
   - `GET /api/health`
6. **`/uploads/*` 需要登录**：由 `backend/app/main.py` 的 `protect_uploads` 中间件校验 Cookie `summer_token` 或 `Authorization: Bearer`，未登录返回 401。不要移除该中间件。
7. **URL 编码绕过与 SPA fallback**：`frontend/nginx.conf` 里除 `/assets/` 外，`.js/.mjs/.json/.map/.ts/.vue` 与 `/@`、`/.vite/`、`/node_modules/`、`/src/` 前缀一律 404，`/assets/` 用 `^~`（防止被正则抢走），`server_tokens off`。不要删这些规则，否则 SPA fallback 会把不存在的敏感路径回成 `200 + index.html`，让扫描器误判。
8. **输入校验**：登录用户名不能含控制字符（`\x00-\x1f`、`\x7f`）、空白或非法代理对，否则 PostgreSQL 报错变 500；`auth.py` 的 `_normalize_username()` 统一返回 `400 用户名格式不正确`。新增入参也要做同类校验，不要把数据库异常直接暴露成 500。
9. **备份包含敏感信息**：`scripts/backup.sh` 产出的 `backups/*.tar.gz` 内含 `source/.env` 和 `db.sql`（全量数据），`backups/` 已 gitignore。任何情况下不得把备份包提交、放到公网、发给第三方；确需外传必须先加密，宿主机上建议 `chmod 600`。
10. **日志不记录凭据**：访问日志在容器 stdout（`docker compose logs -f frontend` 为 nginx combined 格式，UTC 时间；`docker compose logs -f backend` 为 uvicorn）。不要把 token、密码、Cookie、`confirm_code` 打进日志。
11. **客户端可伪造项仅作参考**：`X-Forwarded-For` 可被请求端伪造，`security.get_client_ip()` 取 XFF 最后一段（防伪造追加），只用于飞书卡片展示和日志，不能当鉴权依据。

## 3. 登录与会话机制（别改错）

- 无密码登录：输入用户名 → 后端校验用户名存在 → 写入 `login_requests` 表（15 位确认码、`expires_at = now + 60s`、记录 IP/UA）→ 发飞书确认卡片（lark-oapi 长连接接收按钮回调）→ 管理员在飞书点同意/拒绝 → 前端轮询 `status`，`approved` 时才下发 JWT。
- 未配置 `FEISHU_APP_ID`/`FEISHU_APP_SECRET` 时登录直接 503，不降级为免确认登录。
- JWT：HS256，默认 7 天（`ACCESS_TOKEN_EXPIRE_MINUTES=10080`），payload 含 `sub/iat/exp`。前端 `api/client.js` 同时写 localStorage 与 Cookie `summer_token`；任何 401 自动清会话并跳 `/login`。Cookie 为 JS 明文可写（同步给 `<img>` 用），不要因此把它当唯一会话来源。
- 前端打包产物（`/assets/*.js`）是公开的，里面的 API 路径字符串属于正常现象（浏览器必须调用），**不要把安全性建立在"隐藏路径"上**，也不要把任何 secret 编译进前端。

## 4. 已完成的审计结论（2026-12-31，可复查）

- 匿名访问 `GET /api/posts`、`/api/tags`、`/api/genealogy`、`/uploads/xxx` → 401；`PUT/DELETE /api/admin/genealogy` → 401；`POST /api/admin/genealogy/images` → 401；`GET/POST /api/admin/genealogy` → 405（方法未定义，未进入业务逻辑）。
- 切到 prod 后：`/package.json`、`/%2e%2e/package.json`、`/node_modules/.vite/deps/_metadata.json`、`/src/store/zupu.js`、`/@vite/client`、`/vite.config.js` → 404；`/%2e%2e%2fpackage.json` → 400。
- 结论：**没有登录绕过，也没有泄露数据库密码、JWT 密钥、飞书凭证**。审计过的旧报告（dev server 暴露源码/清单/构建缓存）对应的是切换前的状态，现已不可复现。
- `/api/auth/login` 的 NUL 用户名 500 已修复为 400。

## 5. 改动后自查清单

- 新增/修改接口是否带 `get_current_user`？是否在匿名白名单外？
- `docker-compose.yml` frontend 是否仍为 `target: prod`、`80:80`、无源码挂载？
- `frontend/nginx.conf` 的 404 规则、`^~ /assets/`、`server_tokens off` 是否还在？
- 是否把任何密钥写进了代码、日志、响应或打包产物？
- 改了前端要 `docker compose up -d --build frontend`；改了 `.env` 要 `docker compose up -d backend`。
- 用 `curl` 复测：`/` 返回 200 页面、`/assets/<hash>.js` 返回 200、`/package.json` 返回 404、`/api/genealogy` 匿名返回 401。
