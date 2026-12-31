# 数据库结构说明

## 概览

| 项目 | 内容 |
| --- | --- |
| 数据库 | PostgreSQL 16（`postgres:16-alpine`，容器名 `db`，不映射宿主机端口） |
| 库名 / 用户 | 由 `.env` 中 `POSTGRES_DB` / `POSTGRES_USER` 决定，默认 `blog` / `blog` |
| 连接串 | `DATABASE_URL=postgresql+psycopg://<user>:<password>@db:5432/<db>` |
| ORM | SQLAlchemy 2.x（`backend/app/models.py`），驱动 `psycopg` |
| 建表方式 | 后端启动时 `init_db()` 执行 `Base.metadata.create_all`，无 Alembic 迁移；字段变更在 `init_db` 中用 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` 做轻量迁移 |
| 持久化 | Docker 卷 `pgdata` |

共 5 张表，无物理外键，关联关系均为逻辑关联：

| 表 | 用途 | 当前数据量 |
| --- | --- | --- |
| `users` | 登录账号（管理员） | 1 |
| `posts` | 博客文章 / 动态 | 1 |
| `genealogy_state` | 族谱全量状态（单行 JSONB） | 1 |
| `genealogy_images` | 族谱人物头像与相册图片元数据 | 0 |
| `login_requests` | 飞书确认登录请求记录 | 0 |

---

## users — 登录账号

| 列 | 类型 | 可空 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `integer` | 否 | 自增序列 | 主键 |
| `username` | `varchar(64)` | 否 | — | 登录名，唯一 |
| `password_hash` | `varchar(255)` | 否 | — | bcrypt 哈希（当前登录流程已改用确认码 + 飞书确认，此列保留兼容） |
| `created_at` | `timestamptz` | 否 | 应用层 `utcnow()` | 创建时间 |

索引：`users_pkey(id)`、`ix_users_username`（UNIQUE）。

启动时若 `ADMIN_USERNAME` 对应账号不存在，会自动创建并写入 `ADMIN_PASSWORD` 的 bcrypt 哈希。

## posts — 文章 / 动态

| 列 | 类型 | 可空 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `integer` | 否 | 自增序列 | 主键 |
| `title` | `varchar(200)` | 否 | — | 标题（1–200 字） |
| `content` | `text` | 否 | `''` | 正文，支持 Markdown |
| `cover_image` | `varchar(500)` | 是 | `NULL` | 封面图 URL，如 `/uploads/xxx.jpg` |
| `tags` | `jsonb` | 否 | `'[]'` | 字符串数组，最多 10 个、每个截断 24 字 |
| `published` | `boolean` | 否 | `true` | `false` 为草稿，仅管理接口可见 |
| `created_at` | `timestamptz` | 否 | 应用层 `utcnow()` | 创建时间 |
| `updated_at` | `timestamptz` | 否 | 应用层 `utcnow()`，更新时刷新 | 更新时间 |

索引：`posts_pkey(id)`。按标签筛选使用 `tags @> ["标签"]` 的 JSONB 包含查询。
首次启动且表为空时会写入 3 篇种子文章（2 篇已发布、1 篇草稿）。

## genealogy_state — 族谱状态

全库仅保留 `id = 1` 的单行记录，整份族谱以 JSONB 文档存储。

| 列 | 类型 | 可空 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `integer` | 否 | 自增序列 | 主键，固定为 `1` |
| `data` | `jsonb` | 否 | `'{}'` | 族谱全量数据，结构见下 |
| `updated_at` | `timestamptz` | 否 | 应用层 `utcnow()`，更新时刷新 | 更新时间 |

索引：`genealogy_state_pkey(id)`。

`data` 字段结构（对应 `schemas.GenealogyData`）：

| 键 | 类型 | 说明 |
| --- | --- | --- |
| `persons` | `object`（`personId -> Person`） | 人物字典，上限 10000 人；`Person` 内部字段由前端 `frontend/src/zupu/types` 定义（姓名、性别、生卒、头像/相册引用、关系等） |
| `siblingOrder` | `object`（`parentId -> personId[]`） | 同辈兄弟姐妹排序 |
| `spouseOrder` | `object`（`personId -> spouseId[]`） | 配偶排序 |
| `selectedPersonId` | `string \| null` | 当前选中人物 |
| `currentTree` | `string \| null` | 当前族谱（树）ID |
| `treeNames` | `object`（`treeId -> name`） | 族谱（树）名称映射 |

写入方式：`PUT /api/admin/genealogy` 整体覆盖保存；`DELETE /api/admin/genealogy` 清空记录并删除全部图片。

## genealogy_images — 族谱图片

| 列 | 类型 | 可空 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `varchar(64)` | 否 | — | 主键，前端可指定或服务端生成 32 位 uuid hex |
| `person_id` | `varchar(64)` | 否 | `''` | 归属人物 ID，逻辑关联 `genealogy_state.data.persons` 的键 |
| `url` | `varchar(500)` | 否 | — | 访问路径，如 `/uploads/genealogy/<id>.<ext>` |
| `format` | `varchar(16)` | 否 | — | 图片格式：`jpeg` / `png` / `gif` / `webp` |
| `kind` | `varchar(16)` | 否 | — | 图片用途：`avatar`（头像）/ `gallery`（相册） |
| `created_at` | `timestamptz` | 否 | 应用层 `utcnow()` | 创建时间 |

索引：`genealogy_images_pkey(id)`、`ix_genealogy_images_person_id(person_id)`。
图片文件本体存放于 `uploads` 卷的 `genealogy/` 子目录，删除记录时同步删除对应文件。

## login_requests — 飞书确认登录请求

| 列 | 类型 | 可空 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `integer` | 否 | 自增序列 | 主键 |
| `request_id` | `varchar(64)` | 否 | — | 前端轮询用随机 ID，唯一，不含敏感信息 |
| `action_token` | `varchar(64)` | 否 | — | 卡片同意/拒绝操作的校验密钥，唯一 |
| `username` | `varchar(64)` | 否 | `''` | 已通过用户名校验的账号 |
| `confirm_code` | `varchar(32)` | 否 | `''` | 15 位随机确认码，用于核对卡片与访客页面 |
| `ip` | `varchar(64)` | 否 | `''` | 访客登录 IP |
| `user_agent` | `varchar(400)` | 否 | `''` | 访客设备信息 |
| `status` | `varchar(16)` | 否 | `'pending'` | 状态：`pending` / `approved` / `denied` / `expired` |
| `message_id` | `varchar(128)` | 是 | `NULL` | 飞书卡片消息 ID，用于原地更新卡片 |
| `created_at` | `timestamptz` | 否 | 应用层 `utcnow()` | 创建时间 |
| `expires_at` | `timestamptz` | 否 | — | 过期时间，默认 `created_at + 60 秒` |

索引：`login_requests_pkey(id)`、`ix_login_requests_request_id`（UNIQUE）、`ix_login_requests_action_token`（UNIQUE）、`ix_login_requests_status`。
注意：记录不会自动清理，会随登录次数累积；过期仅在轮询/操作时把状态标记为 `expired`，可按需定期清理历史行。

---

## 常用运维命令

```bash
# 进入 psql（在项目根目录）
source .env && docker compose exec db psql -U "${POSTGRES_USER:-blog}" -d "${POSTGRES_DB:-blog}"

# 查看某张表结构
docker compose exec db psql -U blog -d blog -c "\d posts"

# 导出全库（与 scripts/backup.sh 一致）
docker compose exec -T db pg_dump -U blog -d blog --clean --if-exists --no-owner > db.sql

# 清理过期登录请求（可选）
docker compose exec db psql -U blog -d blog -c "DELETE FROM login_requests WHERE expires_at < now() - interval '1 day';"
```
