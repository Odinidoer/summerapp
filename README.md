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

## 生产部署说明

`frontend/Dockerfile` 额外保留了 `prod` 阶段（构建静态文件 + nginx，反向代理 `/api` 与 `/uploads` 到后端），后端镜像本身使用非 reload 的命令。上线时可将 `docker-compose.yml` 中 frontend 的 `build.target` 改为 `prod`、端口改回 `8080:80` 并去掉源码挂载；同时务必修改 `.env` 中的 `JWT_SECRET`、`ADMIN_PASSWORD` 与数据库密码。
