"""飞书开放平台客户端：发送登录确认卡片、处理卡片回传交互（长连接）。"""

import json
import logging
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from .config import settings

logger = logging.getLogger("app.feishu")

API_BASE = "https://open.feishu.cn/open-apis"
CN_TZ = timezone(timedelta(hours=8))


class FeishuError(Exception):
    pass


_token_cache = {"token": "", "expires_at": 0.0}
_chat_cache = {"chat_id": ""}


def _api(
    method: str,
    path: str,
    payload: dict | None = None,
    token: str | None = None,
    params: dict | None = None,
) -> dict:
    url = API_BASE + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    data = (
        json.dumps(payload, ensure_ascii=False).encode("utf-8")
        if payload is not None
        else None
    )
    headers = {"Content-Type": "application/json; charset=utf-8"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read().decode("utf-8"))
        except Exception:
            raise FeishuError(f"HTTP {e.code}") from e
    except Exception as e:
        raise FeishuError(f"请求飞书开放平台失败：{e}") from e

    code = body.get("code", 0)
    if code != 0:
        raise FeishuError(f"{body.get('msg') or '飞书接口返回错误'}（code={code}）")
    return body


def get_tenant_token() -> str:
    now = time.time()
    if _token_cache["token"] and now < _token_cache["expires_at"] - 300:
        return _token_cache["token"]
    body = _api(
        "POST",
        "/auth/v3/tenant_access_token/internal",
        {
            "app_id": settings.feishu_app_id,
            "app_secret": settings.feishu_app_secret,
        },
    )
    _token_cache["token"] = body["tenant_access_token"]
    _token_cache["expires_at"] = now + int(body.get("expire", 7200))
    return _token_cache["token"]


def resolve_receiver() -> tuple[str, str]:
    """确定确认消息的接收方：优先用配置，其次取机器人所在的第一个会话。"""
    rid = settings.feishu_receiver_id.strip()
    if rid:
        rtype = settings.feishu_receiver_type.strip()
        if not rtype:
            if rid.startswith("oc_"):
                rtype = "chat_id"
            elif rid.startswith("ou_"):
                rtype = "open_id"
            elif rid.startswith("on_"):
                rtype = "union_id"
            else:
                rtype = "email"
        return rtype, rid

    if _chat_cache["chat_id"]:
        return "chat_id", _chat_cache["chat_id"]

    body = _api("GET", "/im/v1/chats", token=get_tenant_token(), params={"page_size": 20})
    items = (body.get("data") or {}).get("items") or []
    if not items:
        raise FeishuError(
            "机器人还未加入任何群聊，请把应用机器人拉进一个群，或在 .env 配置 FEISHU_RECEIVER_ID"
        )
    _chat_cache["chat_id"] = items[0]["chat_id"]
    return "chat_id", _chat_cache["chat_id"]


def _now_text() -> str:
    return datetime.now(CN_TZ).strftime("%Y-%m-%d %H:%M:%S")


def build_result_card(status: str, ip: str, confirm_code: str) -> dict:
    """确认后的结果卡片（用于回调原地替换 / 消息更新）。"""
    if status == "approved":
        template, title, markdown = (
            "green",
            "登录已同意",
            f"**登录已同意**\n\n确认码：{confirm_code}\n登录 IP：{ip}\n处理时间：{_now_text()}",
        )
    elif status == "denied":
        template, title, markdown = (
            "red",
            "登录已拒绝",
            f"**登录已拒绝**\n\n确认码：{confirm_code}\n登录 IP：{ip}\n处理时间：{_now_text()}",
        )
    elif status == "expired":
        template, title, markdown = (
            "grey",
            "登录已过期",
            f"**登录请求已过期**\n\n确认码：{confirm_code}\n登录 IP：{ip}\n请让访客重新登录。",
        )
    else:
        template, title, markdown = (
            "blue",
            "登录请求处理中",
            f"**登录请求处理中**\n\n确认码：{confirm_code}\n登录 IP：{ip}",
        )
    return {
        "config": {"wide_screen_mode": True},
        "header": {
            "template": template,
            "title": {"tag": "plain_text", "content": title},
        },
        "elements": [
            {"tag": "div", "text": {"tag": "lark_md", "content": markdown}},
        ],
    }


def _build_request_card(
    username: str,
    confirm_code: str,
    ip: str,
    user_agent: str,
    created_at: datetime,
    action_token: str,
) -> dict:
    local_time = created_at.astimezone(CN_TZ).strftime("%Y-%m-%d %H:%M:%S")
    ua = user_agent or "未知设备"
    if len(ua) > 90:
        ua = ua[:87] + "..."
    expire_seconds = max(10, settings.login_request_expire_seconds)
    return {
        "config": {"wide_screen_mode": True},
        "header": {
            "template": "orange",
            "title": {
                "tag": "plain_text",
                "content": f"登录确认请求（确认码 {confirm_code}）",
            },
        },
        "elements": [
            {
                "tag": "div",
                "text": {
                    "tag": "lark_md",
                    "content": (
                        f"**确认码：{confirm_code}**（请与访客页面显示的确认码核对一致）\n"
                        f"**登录账号**：{username}\n"
                        f"**登录 IP**：{ip}\n"
                        f"**设备信息**：{ua}\n"
                        f"**请求时间**：{local_time}"
                    ),
                },
            },
            {
                "tag": "note",
                "elements": [
                    {
                        "tag": "plain_text",
                        "content": f"确认码与 IP 均一致再点同意；如非本人操作请点「拒绝」，请求 {expire_seconds} 秒内有效。",
                    }
                ],
            },
            {
                "tag": "action",
                "actions": [
                    {
                        "tag": "button",
                        "text": {"tag": "plain_text", "content": "同意登录"},
                        "type": "primary",
                        "value": {"action": "approve", "token": action_token},
                    },
                    {
                        "tag": "button",
                        "text": {"tag": "plain_text", "content": "拒绝"},
                        "type": "danger",
                        "value": {"action": "deny", "token": action_token},
                    },
                ],
            },
        ],
    }


def send_login_approval_card(
    username: str,
    confirm_code: str,
    ip: str,
    user_agent: str,
    created_at: datetime,
    action_token: str,
) -> str:
    card = _build_request_card(
        username, confirm_code, ip, user_agent, created_at, action_token
    )
    rtype, rid = resolve_receiver()
    body = _api(
        "POST",
        "/im/v1/messages",
        {
            "receive_id": rid,
            "msg_type": "interactive",
            "content": json.dumps(card, ensure_ascii=False),
        },
        token=get_tenant_token(),
        params={"receive_id_type": rtype},
    )
    return (body.get("data") or {}).get("message_id", "")


def update_login_result_card(
    message_id: str, approved: bool, ip: str, confirm_code: str = ""
) -> None:
    """确认后把飞书卡片更新为最终结果（失败不影响主流程）。"""
    if not message_id:
        return
    card = build_result_card("approved" if approved else "denied", ip, confirm_code)
    _api(
        "PATCH",
        f"/im/v1/messages/{message_id}",
        {"content": json.dumps(card, ensure_ascii=False)},
        token=get_tenant_token(),
    )


# ---------- 卡片回传交互（长连接回调） ----------


def _handle_card_action(data):
    """飞书卡片按钮回调：直接更新登录请求状态，并返回新卡片原地替换 + toast。"""
    from lark_oapi.event.callback.model.p2_card_action_trigger import (
        P2CardActionTriggerResponse,
    )

    from .database import SessionLocal
    from .models import LoginRequest

    value = {}
    try:
        if data.event and data.event.action and data.event.action.value:
            value = data.event.action.value
    except Exception:
        value = {}

    action = value.get("action")
    token = value.get("token")

    status = "unknown"
    ip = ""
    confirm_code = ""
    if token:
        now = datetime.now(timezone.utc)
        with SessionLocal() as db:
            record = (
                db.query(LoginRequest).filter(LoginRequest.action_token == token).first()
            )
            if record is not None:
                if record.status == "pending":
                    if record.expires_at <= now:
                        record.status = "expired"
                    elif action in ("approve", "deny"):
                        record.status = "approved" if action == "approve" else "denied"
                    db.commit()
                status = record.status
                ip = record.ip
                confirm_code = record.confirm_code

    if status == "approved":
        toast = {"type": "success", "content": "已同意登录"}
    elif status == "denied":
        toast = {"type": "info", "content": "已拒绝登录"}
    elif status == "expired":
        toast = {"type": "warning", "content": "请求已过期，请让访客重新登录"}
    elif status == "unknown":
        toast = {"type": "error", "content": "登录请求不存在或已失效"}
    else:
        toast = {"type": "info", "content": "该请求已处理"}

    card = build_result_card(status, ip, confirm_code)
    return P2CardActionTriggerResponse(
        {"toast": toast, "card": {"type": "raw", "data": card}}
    )


def _run_ws_client() -> None:
    try:
        import lark_oapi as lark
        from lark_oapi.ws import Client as WsClient

        event_handler = (
            lark.EventDispatcherHandler.builder("", "")
            .register_p2_card_action_trigger(_handle_card_action)
            .build()
        )
        client = WsClient(
            settings.feishu_app_id,
            settings.feishu_app_secret,
            event_handler=event_handler,
            log_level=lark.LogLevel.WARNING,
        )
        logger.info("飞书卡片回传长连接启动中…")
        client.start()
    except Exception as exc:  # noqa: BLE001
        logger.warning("飞书卡片回传长连接异常退出：%s", exc)


def start_card_callback_ws() -> None:
    """启动后台线程，通过长连接接收飞书卡片回调（未配置飞书时跳过）。"""
    if not settings.feishu_app_id or not settings.feishu_app_secret:
        return
    thread = threading.Thread(
        target=_run_ws_client, name="feishu-card-callback", daemon=True
    )
    thread.start()
