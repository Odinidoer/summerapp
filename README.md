# 夏日小站 · 个人手机博客/动态

一个移动端优先的个人图文动态应用：游客浏览、搜索、按标签筛选；管理员登录后在后台发布、编辑、设为草稿或删除文章，支持封面图和正文插图上传。

技术栈：**Vue 3 + Vite** · **FastAPI + SQLAlchemy** · **PostgreSQL** · **Docker Compose**，开发模式下前后端均支持热重载。

## 快速开始

```bash
# 1. 准备环境变量（首次启动会自动创建数据库表、管理员账号和示例文章）
cp .env.example .env

# 2. 构建并启动（首次会拉取镜像、安装依赖，需要几分钟）
docker compose up -d --build

# 3. 查看容器状态与日志
docker compose ps
docker compose logs -f backend frontend
```

启动后访问：

| 地址 | 说明 |
| --- | --- |
| http://服务器IP/ | 手机页面（80 端口，经宿主机 nginx 反代到 8080） |
| http://服务器IP:8080 | 手机页面（前端 dev server 直连端口） |
| http://127.0.0.1:8000/docs | FastAPI 接口文档（Swagger，仅宿主机本机可访问） |

> 安全说明：PostgreSQL（5432）不映射宿主机端口，仅在 Docker 内网可达；后端 8000 仅绑定 `127.0.0.1`，不暴露到局域网/公网，外部请求统一经前端 80/8080 代理进入。

### 通过 80 端口访问

宿主机自带的 nginx 占用了 80 端口（同机还有 3389 端口的转发站点，不能直接停掉 nginx），因此采用反向代理方式把 80 转发到前端容器映射的 `127.0.0.1:8080`，配置保存在 `deploy/nginx/port80.conf`，已安装到 `/etc/nginx/sites-available/default`（原文件备份为 `default.bak`）。重新安装命令：

```bash
sudo cp deploy/nginx/port80.conf /etc/nginx/sites-available/default
sudo nginx -t && sudo systemctl reload nginx
```

该代理支持 WebSocket 升级，通过 80 端口访问时 HMR 同样生效。

默认管理员账号在 `.env` 中配置，登录入口在页面底部「登录」或右上角图标。

## 开发模式与热重载

`docker-compose.yml` 默认就是开发模式，源码目录通过 bind mount 挂载进容器：

- **前端**：容器内运行 `vite dev server`（端口 5173，映射到宿主机 `WEB_PORT`，默认 8080）。修改 `frontend/src/**` 下的 `.vue` / `.js` / `.css` 后浏览器自动热更新（HMR）。
  - Vite 将 `/api`、`/uploads` 代理到后端 `http://backend:8000`（由 `VITE_PROXY_TARGET` 控制）。
  - `VITE_HMR_CLIENT_PORT` 告诉浏览器 HMR websocket 的连接端口，修改 `WEB_PORT` 时会自动同步。
  - 若在 WSL / 远程目录等场景下保存文件后没有触发更新，把 `.env` 里的 `VITE_USE_POLLING=1` 打开轮询后重建前端容器即可。
- **后端**：容器内运行 `uvicorn --reload`，修改 `backend/app/**` 下的 `.py` 文件后自动重启加载，无需重建镜像。
- **修改依赖**（`backend/requirements.txt` 或 `frontend/package.json`）需要重新构建：`docker compose up -d --build`。
- **数据库**：PostgreSQL 数据持久化在 `pgdata` 卷，上传的图片持久化在 `uploads` 卷。

## 目录结构

```
summer-app/
├── docker-compose.yml          # db + backend + frontend 编排（开发模式）
├── .env.example                # 环境变量模板
├── deploy/nginx/port80.conf    # 宿主机 nginx 80 端口反代配置
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   └── app/
│       ├── main.py             # FastAPI 入口、初始化建表/种子数据
│       ├── config.py           # pydantic-settings 配置
│       ├── database.py         # SQLAlchemy engine/session
│       ├── models.py           # User、Post 模型
│       ├── schemas.py          # Pydantic 请求/响应模型
│       ├── security.py         # bcrypt 密码哈希 + JWT 鉴权
│       └── routers/
│           ├── auth.py         # 登录、当前用户
│           └── posts.py        # 公开文章接口 + 管理接口 + 图片上传
└── frontend/
    ├── Dockerfile              # dev / build / prod 多阶段
    ├── nginx.conf              # 生产镜像用 nginx 配置
    ├── vite.config.js
    └── src/
        ├── api/client.js       # fetch 封装、自动附带 token
        ├── store/auth.js       # 登录状态
        ├── router/index.js     # 路由与登录守卫
        ├── utils/format.js     # 日期/摘要格式化
        ├── views/
        │   ├── HomeView.vue        # 首页信息流（搜索、标签筛选、分页）
        │   ├── PostDetailView.vue  # 文章详情（Markdown 渲染）
        │   ├── LoginView.vue       # 管理员登录
        │   ├── AdminView.vue       # 内容管理（发布/草稿切换、删除）
        │   └── PostEditView.vue    # 新建/编辑（封面、插图上传）
        ├── App.vue             # 手机外壳 + 底部导航
        └── style.css           # 全局样式（移动端设计）
```

## 接口一览

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| POST | `/api/auth/login` | 否 | 登录，返回 JWT |
| GET | `/api/auth/me` | 是 | 当前登录用户 |
| GET | `/api/posts` | 否 | 已发布文章列表（`page` `size` `tag` `q`） |
| GET | `/api/posts/{id}` | 否 | 已发布文章详情 |
| GET | `/api/tags` | 否 | 标签及数量统计 |
| GET | `/api/admin/posts` | 是 | 全部文章（含草稿） |
| GET | `/api/admin/posts/{id}` | 是 | 单篇文章（含草稿） |
| POST | `/api/admin/posts` | 是 | 新建文章 |
| PUT | `/api/admin/posts/{id}` | 是 | 更新文章 |
| PATCH | `/api/admin/posts/{id}/publish` | 是 | 切换发布/草稿 |
| DELETE | `/api/admin/posts/{id}` | 是 | 删除文章 |
| POST | `/api/admin/upload` | 是 | 上传图片（JPG/PNG/GIF/WEBP，默认上限 5MB） |
| GET | `/api/health` | 否 | 健康检查 |

## 飞书确认登录（用户名 + 随机确认码 + 飞书确认）

登录不再使用密码，采用「用户名 + 随机确认码 + 飞书确认」：

1. 访客只需输入用户名，后端校验用户名存在后生成一次性登录请求（默认 60 秒内有效）与 15 位随机确认码，并向飞书发送确认卡片（用户名不存在直接拒绝，不发飞书消息）
2. 飞书卡片包含：**确认码**、登录账号、**登录 IP**、设备信息、请求时间；同时访客页面显示大号**确认码**
3. 管理员核对「卡片确认码 == 访客页面确认码」且 IP 正常后，直接在飞书卡片上点「同意登录」或「拒绝」（点击后卡片原地更新为结果并弹出 toast，不跳转网页；同网络多人同时登录也能靠确认码区分）
4. 访客页面轮询状态，同意后自动登录；拒绝/过期会提示并可重新发送；确认后飞书卡片更新为最终结果

未配置 `FEISHU_APP_ID` / `FEISHU_APP_SECRET` 时无法登录（返回 503），不会降级为无确认登录。登录态有效期为 7 天（JWT 有效期与 Cookie max-age 均为一周），一周内免登录。

### 飞书开放平台配置

应用需要：

1. 开启「机器人」应用能力
2. 权限管理开通：`im:message:send_as_bot`（以机器人身份发送消息）；如需自动定位机器人所在会话，还需 `im:chat:readonly`（或直接在 `.env` 配置 `FEISHU_RECEIVER_ID`）
3. 「事件与回调」→「回调配置」中，订阅方式选择 **使用长连接接收回调**（后端启动 `lark-oapi` WebSocket 长连接接收卡片按钮回调，无需公网 HTTPS 回调地址）
4. 创建并发布应用版本，且机器人可见范围包含接收人 / 机器人已加入目标群
5. 将机器人拉进一个群（如未配置 `FEISHU_RECEIVER_ID`，确认卡片会发到机器人所在的第一个群）

### 相关环境变量

| 变量 | 说明 |
| --- | --- |
| `FEISHU_APP_ID` / `FEISHU_APP_SECRET` | 飞书应用凭证，留空则回退为仅账号密码登录 |
| `FEISHU_RECEIVER_ID` / `FEISHU_RECEIVER_TYPE` | 接收确认消息的对象，留空则自动取机器人所在第一个群；类型可按 `oc_`/`ou_`/`on_` 前缀自动判断，也可显式指定 `chat_id`/`open_id`/`union_id`/`email` |
| `PUBLIC_BASE_URL` | 保留项（卡片按钮现已改为长连接回传交互，不再生成跳转链接，可留空） |
| `LOGIN_REQUEST_EXPIRE_SECONDS` | 确认请求有效期，默认 60 秒（超过后请求失效，需重新发起） |

相关接口：`POST /api/auth/login`（传 `username`；返回 `require_confirm`、`request_id`、`confirm_code`、`expires_in`，不直接返回 token）、`GET /api/auth/feishu/status/{request_id}`（轮询状态，同意后返回 JWT）、`GET /api/auth/feishu/action?token=...&action=approve|deny`（卡片按钮入口，返回结果页）。

## 备份与跨服务器迁移

提供两个脚本，可把**源码 + `.env` + PostgreSQL 全量数据 + 上传图片**打成一个归档包，在新服务器上一条命令还原。

### 1. 在旧服务器执行备份

```bash
./scripts/backup.sh
# 或指定输出目录：./scripts/backup.sh /data/backups
```

生成 `backups/summer-app-backup-YYYYmmdd-HHMMSS.tar.gz`，包含：

| 内容 | 说明 |
| --- | --- |
| `source/` | 完整项目源码（含 `.env`、`.git`，不含 `node_modules` / `backups`） |
| `db.sql` | `pg_dump --clean --if-exists --no-owner` 导出的数据库 |
| `uploads/` | 上传的所有图片文件 |
| `manifest.json` | 备份时间、主机名、数据库名、图片数量 |

### 2. 在新服务器执行恢复

前提：新服务器已安装 Docker 与 Docker Compose 插件，且能联网拉取镜像/依赖。

```bash
# 把备份包和恢复脚本传到新服务器后（只需这两个文件）
./scripts/restore.sh summer-app-backup-20261231-134306.tar.gz
# 可选参数：指定目标目录 / 覆盖已有目录 / 自动配置 80 端口反代
./scripts/restore.sh <备份包.tar.gz> /opt/summer-app --force --with-nginx
```

恢复脚本会自动完成：解压源码 → 启动数据库并导入 `db.sql` → `docker compose up -d --build` 构建启动 → 等待后端健康 → 还原上传图片 → 打印访问地址与容器状态。恢复后数据库内容、管理员账号、已上传图片与原服务器一致。

注意事项：

- 备份包内含 `.env`（数据库密码、JWT 密钥、管理员账号），请妥善保管，不要提交到 git 或公开渠道。
- 宿主机 nginx 的 80 端口反代配置依赖目标服务器环境，不会在恢复时自动覆盖；需要时加 `--with-nginx` 参数，或恢复后按上文手动安装 `deploy/nginx/port80.conf`。
- 新服务器首次恢复需要联网构建镜像（与首次部署耗时相近）；同机重复演练可复用构建缓存。

## 生产部署说明

`frontend/Dockerfile` 额外保留了 `prod` 阶段（构建静态文件 + nginx，反向代理 `/api` 与 `/uploads` 到后端），后端镜像本身使用非 reload 的命令。上线时可将 `docker-compose.yml` 中 frontend 的 `build.target` 改为 `prod`、端口改回 `8080:80` 并去掉源码挂载；同时务必修改 `.env` 中的 `JWT_SECRET`、`ADMIN_PASSWORD` 与数据库密码。
