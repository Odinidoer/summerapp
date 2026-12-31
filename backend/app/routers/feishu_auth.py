"""飞书确认登录：轮询确认状态 + 飞书卡片上的同意/拒绝入口。

登录请求由 /api/auth/login 在账号密码校验通过后创建，本模块不提供免密发起入口。
"""

import html
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from .. import feishu
from ..config import settings
from ..database import get_db
from ..models import LoginRequest, User
from ..schemas import FeishuLoginStatusOut
from ..security import create_access_token

router = APIRouter(prefix="/api/auth/feishu", tags=["feishu-auth"])


def _result_page(title: str, message: str, ok: bool) -> str:
    icon = "✅" if ok else "⛔"
    accent = "#22a06b" if ok else "#e5484d"
    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{html.escape(title)}</title>
<style>
  body {{ margin: 0; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; background: #f7f4ef; color: #23272f; display: flex; min-height: 100vh; align-items: center; justify-content: center; }}
  .card {{ background: #fff; border-radius: 18px; padding: 40px 28px; max-width: 340px; width: calc(100% - 48px); text-align: center; box-shadow: 0 8px 30px rgba(35,39,47,.08); }}
  .icon {{ font-size: 46px; }}
  h1 {{ font-size: 22px; margin: 14px 0 8px; color: {accent}; }}
  p {{ margin: 0; color: #7b828f; font-size: 14px; line-height: 1.7; }}
</style>
</head>
<body>
  <div class="card">
    <div class="icon">{icon}</div>
    <h1>{html.escape(title)}</h1>
    <p>{html.escape(message)}</p>
  </div>
</body>
</html>"""


@router.get("/status/{request_id}", response_model=FeishuLoginStatusOut)
def get_feishu_login_status(request_id: str, db: Session = Depends(get_db)):
    record = (
        db.query(LoginRequest).filter(LoginRequest.request_id == request_id).first()
    )
    if record is None:
        raise HTTPException(status_code=404, detail="登录请求不存在")

    now = datetime.now(timezone.utc)
    if record.status == "pending" and record.expires_at <= now:
        record.status = "expired"
        db.commit()

    out = FeishuLoginStatusOut(status=record.status)
    if record.status == "approved":
        # 只允许下发该请求在登录时校验通过的那个账号
        username = record.username or settings.admin_username
        user = db.query(User).filter(User.username == username).first()
        if user is None:
            raise HTTPException(status_code=500, detail="用户不存在")
        out.access_token = create_access_token(user.username)
        out.username = user.username
    return out


@router.get("/action", response_class=HTMLResponse)
def handle_feishu_action(
    token: str = Query(..., max_length=128),
    action: str = Query(..., max_length=16),
    db: Session = Depends(get_db),
):
    if action not in ("approve", "deny"):
        return HTMLResponse(
            _result_page("无效操作", "未知的确认动作。", ok=False), status_code=400
        )

    record = (
        db.query(LoginRequest).filter(LoginRequest.action_token == token).first()
    )
    if record is None:
        return HTMLResponse(
            _result_page("请求不存在", "确认链接无效或已被清理。", ok=False),
            status_code=404,
        )

    now = datetime.now(timezone.utc)
    if record.status == "pending":
        if record.expires_at <= now:
            record.status = "expired"
        else:
            record.status = "approved" if action == "approve" else "denied"
        db.commit()
        if record.status in ("approved", "denied") and record.message_id:
            try:
                feishu.update_login_result_card(
                    record.message_id,
                    record.status == "approved",
                    record.ip,
                    record.confirm_code,
                )
            except feishu.FeishuError:
                pass

    if record.status == "approved":
        return HTMLResponse(
            _result_page("已同意登录", "请回到原设备，页面会自动进入。", ok=True)
        )
    if record.status == "denied":
        return HTMLResponse(
            _result_page("已拒绝登录", "访客将无法登录，可关闭此页面。", ok=False)
        )
    if record.status == "expired":
        return HTMLResponse(
            _result_page("请求已过期", "该登录请求已超过有效期，请让访客重新登录。", ok=False)
        )
    return HTMLResponse(_result_page("处理中", "请稍候。", ok=True))
