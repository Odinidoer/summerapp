import re
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..models import GenealogyImage, GenealogyState
from ..schemas import GenealogyData, GenealogyImageOut, GenealogyOut, GenealogySave
from ..security import get_current_user

public_router = APIRouter(
    prefix="/api", tags=["genealogy"], dependencies=[Depends(get_current_user)]
)
admin_router = APIRouter(
    prefix="/api/admin", tags=["genealogy"], dependencies=[Depends(get_current_user)]
)

STATE_ID = 1
IMAGE_DIR_NAME = "genealogy"

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": (".jpg", "jpeg"),
    "image/png": (".png", "png"),
    "image/gif": (".gif", "gif"),
    "image/webp": (".webp", "webp"),
}

IMAGE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _image_dir() -> Path:
    path = settings.upload_dir / IMAGE_DIR_NAME
    path.mkdir(parents=True, exist_ok=True)
    return path


def _image_out(row: GenealogyImage) -> GenealogyImageOut:
    return GenealogyImageOut(
        id=row.id,
        personId=row.person_id,
        url=row.url,
        format=row.format,
        kind=row.kind,
    )


def _remove_file(url: str) -> None:
    name = Path(url).name
    if not name:
        return
    path = settings.upload_dir / IMAGE_DIR_NAME / name
    try:
        if path.is_file():
            path.unlink()
    except OSError:
        pass


def _clear_all_images(db: Session) -> None:
    rows = db.query(GenealogyImage).all()
    for row in rows:
        _remove_file(row.url)
        db.delete(row)
    db.commit()


@public_router.get("/genealogy", response_model=GenealogyOut)
def get_genealogy(db: Session = Depends(get_db)):
    row = db.get(GenealogyState, STATE_ID)
    raw = row.data if row and isinstance(row.data, dict) else {}
    data = GenealogyData(
        persons=raw.get("persons") or {},
        siblingOrder=raw.get("siblingOrder") or {},
        spouseOrder=raw.get("spouseOrder") or {},
        selectedPersonId=raw.get("selectedPersonId"),
        currentTree=raw.get("currentTree"),
        treeNames=raw.get("treeNames") or {},
    )
    images = (
        db.query(GenealogyImage)
        .order_by(GenealogyImage.created_at.asc(), GenealogyImage.id.asc())
        .all()
    )
    return GenealogyOut(data=data, images=[_image_out(img) for img in images])


@admin_router.put("/genealogy")
def save_genealogy(payload: GenealogySave, db: Session = Depends(get_db)):
    row = db.get(GenealogyState, STATE_ID)
    if row is None:
        row = GenealogyState(id=STATE_ID, data=payload.data.model_dump())
        db.add(row)
    else:
        row.data = payload.data.model_dump()
    db.commit()
    return {"status": "ok"}


@admin_router.delete("/genealogy", status_code=status.HTTP_204_NO_CONTENT)
def clear_genealogy(db: Session = Depends(get_db)):
    row = db.get(GenealogyState, STATE_ID)
    if row is not None:
        db.delete(row)
    _clear_all_images(db)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin_router.post("/genealogy/images", response_model=GenealogyImageOut)
async def upload_genealogy_image(
    file: UploadFile = File(...),
    person_id: str = Form(..., max_length=64),
    kind: str = Form(...),
    image_id: str | None = Form(None),
    db: Session = Depends(get_db),
):
    if kind not in ("avatar", "gallery"):
        raise HTTPException(status_code=400, detail="图片类型不合法")

    type_info = ALLOWED_IMAGE_TYPES.get(file.content_type or "")
    if type_info is None:
        raise HTTPException(status_code=400, detail="仅支持 JPG / PNG / GIF / WEBP 图片")
    ext, fmt = type_info

    if image_id:
        if not IMAGE_ID_RE.fullmatch(image_id):
            raise HTTPException(status_code=400, detail="图片 ID 不合法")
        new_id = image_id
    else:
        new_id = uuid.uuid4().hex

    limit = settings.max_upload_mb * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(status_code=413, detail=f"图片不能超过 {settings.max_upload_mb}MB")
    if not data:
        raise HTTPException(status_code=400, detail="图片内容为空")

    image_dir = _image_dir()
    filename = f"{new_id}{ext}"
    (image_dir / filename).write_bytes(data)
    url = f"/uploads/{IMAGE_DIR_NAME}/{filename}"

    row = db.get(GenealogyImage, new_id)
    if row is None:
        row = GenealogyImage(
            id=new_id,
            person_id=person_id,
            url=url,
            format=fmt,
            kind=kind,
        )
        db.add(row)
    else:
        if row.url != url:
            _remove_file(row.url)
        row.person_id = person_id
        row.url = url
        row.format = fmt
        row.kind = kind
    db.commit()
    db.refresh(row)
    return _image_out(row)


@admin_router.delete("/genealogy/images", status_code=status.HTTP_204_NO_CONTENT)
def clear_genealogy_images(db: Session = Depends(get_db)):
    _clear_all_images(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin_router.delete("/genealogy/images/{image_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_genealogy_image(image_id: str, db: Session = Depends(get_db)):
    row = db.get(GenealogyImage, image_id)
    if row is not None:
        _remove_file(row.url)
        db.delete(row)
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
