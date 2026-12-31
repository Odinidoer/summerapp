from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from . import feishu
from .config import settings
from .database import Base, SessionLocal, engine
from .models import GenealogyImage, GenealogyState, Post, User
from .routers import auth, feishu_auth, genealogy, posts
from .security import get_username_from_token, hash_password

logging.basicConfig(level=logging.INFO, format="%(levelname)s:     %(name)s - %(message)s")

SEED_POSTS = [
    {
        "title": "欢迎来到我的夏日小站",
        "content": (
            "这里是我的个人博客，用来记录生活的点滴。\n\n"
            "## 可以做些什么\n\n"
            "- 浏览我发布的**图文动态**\n"
            "- 按标签或关键词搜索文章\n"
            "- 登录后台后可以发布、编辑、隐藏或删除文章\n\n"
            "> 内容支持 Markdown 语法，写起来很顺手。\n\n"
            "点击下方按钮或右上角图标进入管理后台开始写作吧。"
        ),
        "tags": ["公告", "开始"],
        "published": True,
    },
    {
        "title": "一篇示例动态：今天的夏天",
        "content": (
            "窗外的蝉鸣一阵接一阵，冰箱里冻着半个西瓜。\n\n"
            "生活不需要很多惊天动地的事情，"
            "把每天的小确幸记下来，就已经很好了。\n\n"
            "```\n夏天 = 冰镇西瓜 + 傍晚的风 + 好心情\n```\n\n"
            "愿你的每一天都像夏天一样明亮。"
        ),
        "tags": ["生活", "随笔"],
        "published": True,
    },
    {
        "title": "草稿：一些还没写完的想法",
        "content": "这是一篇草稿，只有管理员在后台能看到，发布后才会出现在首页。",
        "tags": ["草稿"],
        "published": False,
    },
]


def init_db() -> None:
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=engine)
    # 轻量字段迁移：为已存在的 login_requests 表补充新列
    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE login_requests ADD COLUMN IF NOT EXISTS username VARCHAR(64) NOT NULL DEFAULT ''"
            )
        )
        conn.execute(
            text(
                "ALTER TABLE login_requests ADD COLUMN IF NOT EXISTS confirm_code VARCHAR(16) NOT NULL DEFAULT ''"
            )
        )
        # 确认码长度调整为 15 位，扩容旧列
        conn.execute(
            text(
                "ALTER TABLE login_requests ALTER COLUMN confirm_code TYPE VARCHAR(32)"
            )
        )
    with SessionLocal() as db:
        admin = db.query(User).filter(User.username == settings.admin_username).first()
        if admin is None:
            db.add(
                User(
                    username=settings.admin_username,
                    password_hash=hash_password(settings.admin_password),
                )
            )
        if db.query(Post).count() == 0:
            now = datetime.now(timezone.utc)
            for index, item in enumerate(SEED_POSTS):
                created = now - timedelta(hours=index * 6)
                db.add(Post(created_at=created, updated_at=created, **item))
        db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    # 启动飞书长连接接收卡片回传回调（点击同意/拒绝直接在飞书内完成）
    feishu.start_card_callback_ws()
    yield


app = FastAPI(title="Summer App API", version="1.0.0", lifespan=lifespan)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(feishu_auth.router)
app.include_router(posts.public_router)
app.include_router(posts.admin_router)
app.include_router(genealogy.public_router)
app.include_router(genealogy.admin_router)


@app.middleware("http")
async def protect_uploads(request: Request, call_next):
    """上传的图片/文件也需要登录态（Cookie 或 Authorization 中的 JWT）。"""
    if request.url.path.startswith("/uploads/"):
        token = request.cookies.get("summer_token") or ""
        if not token:
            auth_header = request.headers.get("authorization") or ""
            if auth_header.lower().startswith("bearer "):
                token = auth_header[7:].strip()
        if not get_username_from_token(token):
            return JSONResponse(status_code=401, content={"detail": "请先登录"})
    return await call_next(request)

settings.upload_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(settings.upload_dir)), name="uploads")


@app.get("/api/health")
def health():
    return {"status": "ok"}
