from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://blog:blogpass@localhost:5432/blog"
    jwt_secret: str = "please-change-this-secret"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24 * 7

    admin_username: str = "admin"
    admin_password: str = "admin123456"

    upload_dir: Path = Path("uploads")
    max_upload_mb: int = 5

    cors_origins: str = "*"

    # 飞书登录确认（访客登录时向管理员飞书发送确认卡片）
    feishu_app_id: str = ""
    feishu_app_secret: str = ""
    # 接收确认消息的对象，留空则自动发到机器人所在的第一个会话
    feishu_receiver_id: str = ""
    # chat_id / open_id / union_id / email，留空时按 ID 前缀自动判断
    feishu_receiver_type: str = ""
    # 飞书卡片按钮跳转的站点公网地址，留空则使用访客请求的 Host
    public_base_url: str = ""
    # 登录确认请求有效期（秒）
    login_request_expire_seconds: int = 60


settings = Settings()
