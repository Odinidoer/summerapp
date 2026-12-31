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


settings = Settings()
