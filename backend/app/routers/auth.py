"""登录：仅校验用户名，生成随机确认码并通过飞书卡片（含登录 IP 与确认码）由管理员确认。"""

import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .. import feishu
from ..config import settings
from ..database import get_db
from ..models import LoginRequest as LoginRequestModel, User
from ..schemas import LoginRequest, TokenResponse, UserOut
from ..security import (
    create_access_token,
    generate_confirm_code,
    get_client_ip,
    get_current_user,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    username = payload.username.strip()
    user = db.query(User).filter(User.username == username).first()
    if user is None:
        raise HTTPException(status_code=401, detail="用户名不存在")

    # 未配置飞书时无法完成二次确认，拒绝登录（避免无密码绕过）
    if not settings.feishu_app_id or not settings.feishu_app_secret:
        raise HTTPException(
            status_code=503, detail="尚未配置飞书登录，无法发送确认请求"
        )

    # 生成一次性随机确认码与登录请求，发送飞书确认卡片
    now = datetime.now(timezone.utc)
    db.query(LoginRequestModel).filter(
        LoginRequestModel.expires_at < now - timedelta(days=1)
    ).delete(synchronize_session=False)

    record = LoginRequestModel(
        request_id=uuid.uuid4().hex,
        action_token=secrets.token_urlsafe(32),
        username=user.username,
        confirm_code=generate_confirm_code(15),
        ip=get_client_ip(request),
        user_agent=(request.headers.get("user-agent") or "")[:400],
        status="pending",
        created_at=now,
        expires_at=now + timedelta(seconds=settings.login_request_expire_seconds),
    )
    db.add(record)
    db.flush()

    try:
        message_id = feishu.send_login_approval_card(
            username=record.username,
            confirm_code=record.confirm_code,
            ip=record.ip,
            user_agent=record.user_agent,
            created_at=now,
            action_token=record.action_token,
        )
    except feishu.FeishuError as exc:
        db.rollback()
        raise HTTPException(
            status_code=502, detail=f"发送飞书确认消息失败：{exc}"
        ) from exc

    record.message_id = message_id
    db.commit()
    return TokenResponse(
        require_confirm=True,
        request_id=record.request_id,
        expires_in=settings.login_request_expire_seconds,
        confirm_code=record.confirm_code,
    )


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user
