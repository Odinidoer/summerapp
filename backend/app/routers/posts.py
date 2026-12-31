import math
import uuid
from collections import Counter

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..models import Post
from ..schemas import (
    PostCreate,
    PostList,
    PostOut,
    PostUpdate,
    PublishUpdate,
    TagCount,
    UploadOut,
)
from ..security import get_current_user

public_router = APIRouter(
    prefix="/api", tags=["posts"], dependencies=[Depends(get_current_user)]
)
admin_router = APIRouter(
    prefix="/api/admin", tags=["admin"], dependencies=[Depends(get_current_user)]
)

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/webp": ".webp",
}


def _apply_search(query, q: str | None):
    if q and q.strip():
        kw = f"%{q.strip()}%"
        query = query.filter(or_(Post.title.ilike(kw), Post.content.ilike(kw)))
    return query


def _paginate(query, page: int, size: int) -> PostList:
    total = query.count()
    items = query.offset((page - 1) * size).limit(size).all()
    pages = max(1, math.ceil(total / size))
    return PostList(items=items, total=total, page=page, size=size, pages=pages)


# ---------- 公开接口 ----------


@public_router.get("/posts", response_model=PostList)
def list_published_posts(
    page: int = Query(1, ge=1),
    size: int = Query(8, ge=1, le=50),
    tag: str | None = Query(None, max_length=64),
    q: str | None = Query(None, max_length=100),
    db: Session = Depends(get_db),
):
    query = db.query(Post).filter(Post.published.is_(True))
    query = _apply_search(query, q)
    if tag:
        query = query.filter(Post.tags.contains([tag]))
    query = query.order_by(Post.created_at.desc(), Post.id.desc())
    return _paginate(query, page, size)


@public_router.get("/posts/{post_id}", response_model=PostOut)
def get_published_post(post_id: int, db: Session = Depends(get_db)):
    post = db.get(Post, post_id)
    if post is None or not post.published:
        raise HTTPException(status_code=404, detail="文章不存在或尚未发布")
    return post


@public_router.get("/tags", response_model=list[TagCount])
def list_tags(db: Session = Depends(get_db)):
    rows = db.query(Post.tags).filter(Post.published.is_(True)).all()
    counter: Counter[str] = Counter()
    for (tags,) in rows:
        counter.update(tags or [])
    return [TagCount(name=name, count=count) for name, count in counter.most_common()]


# ---------- 管理接口 ----------


@admin_router.get("/posts", response_model=PostList)
def admin_list_posts(
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=100),
    q: str | None = Query(None, max_length=100),
    db: Session = Depends(get_db),
):
    query = _apply_search(db.query(Post), q)
    query = query.order_by(Post.created_at.desc(), Post.id.desc())
    return _paginate(query, page, size)


@admin_router.get("/posts/{post_id}", response_model=PostOut)
def admin_get_post(post_id: int, db: Session = Depends(get_db)):
    post = db.get(Post, post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    return post


@admin_router.post("/posts", response_model=PostOut, status_code=status.HTTP_201_CREATED)
def create_post(payload: PostCreate, db: Session = Depends(get_db)):
    post = Post(**payload.model_dump())
    db.add(post)
    db.commit()
    db.refresh(post)
    return post


@admin_router.put("/posts/{post_id}", response_model=PostOut)
def update_post(post_id: int, payload: PostUpdate, db: Session = Depends(get_db)):
    post = db.get(Post, post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(post, field, value)
    db.commit()
    db.refresh(post)
    return post


@admin_router.patch("/posts/{post_id}/publish", response_model=PostOut)
def set_publish_state(post_id: int, payload: PublishUpdate, db: Session = Depends(get_db)):
    post = db.get(Post, post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    post.published = payload.published
    db.commit()
    db.refresh(post)
    return post


@admin_router.delete("/posts/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_post(post_id: int, db: Session = Depends(get_db)):
    post = db.get(Post, post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    db.delete(post)
    db.commit()


@admin_router.post("/upload", response_model=UploadOut)
async def upload_image(file: UploadFile = File(...)):
    ext = ALLOWED_IMAGE_TYPES.get(file.content_type or "")
    if ext is None:
        raise HTTPException(status_code=400, detail="仅支持 JPG / PNG / GIF / WEBP 图片")
    limit = settings.max_upload_mb * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(status_code=413, detail=f"图片不能超过 {settings.max_upload_mb}MB")
    if not data:
        raise HTTPException(status_code=400, detail="图片内容为空")
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{ext}"
    (settings.upload_dir / filename).write_bytes(data)
    return UploadOut(url=f"/uploads/{filename}")
