from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .config import settings
from .database import Base, SessionLocal, engine
from .models import Post, User
from .routers import auth, posts
from .security import hash_password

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
app.include_router(posts.public_router)
app.include_router(posts.admin_router)

settings.upload_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(settings.upload_dir)), name="uploads")


@app.get("/api/health")
def health():
    return {"status": "ok"}
