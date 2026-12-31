from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator


class LoginRequest(BaseModel):
    # 仅校验用户名是否存在；不再校验密码，改用随机确认码 + 飞书确认
    username: str


class TokenResponse(BaseModel):
    token_type: str = "bearer"
    # 未启用飞书确认时直接返回 token；启用时仅返回待确认信息
    access_token: str | None = None
    username: str | None = None
    require_confirm: bool = False
    request_id: str | None = None
    expires_in: int | None = None
    confirm_code: str | None = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str


class PostBase(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    content: str = ""
    cover_image: str | None = Field(default=None, max_length=500)
    tags: list[str] = Field(default_factory=list)
    published: bool = True

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("标题不能为空")
        return v

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, v: list[str]) -> list[str]:
        seen: list[str] = []
        for tag in v:
            t = str(tag).strip().lstrip("#").strip()
            if t and t not in seen:
                seen.append(t[:24])
        return seen[:10]

    @field_validator("cover_image")
    @classmethod
    def clean_cover(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        return v or None


class PostCreate(PostBase):
    pass


class PostUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    content: str | None = None
    cover_image: str | None = Field(default=None, max_length=500)
    tags: list[str] | None = None
    published: bool | None = None

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v:
            raise ValueError("标题不能为空")
        return v

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return None
        seen: list[str] = []
        for tag in v:
            t = str(tag).strip().lstrip("#").strip()
            if t and t not in seen:
                seen.append(t[:24])
        return seen[:10]

    @field_validator("cover_image")
    @classmethod
    def clean_cover(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        return v or None


class PublishUpdate(BaseModel):
    published: bool


class PostOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    content: str
    cover_image: str | None
    tags: list[str]
    published: bool
    created_at: datetime
    updated_at: datetime


class PostList(BaseModel):
    items: list[PostOut]
    total: int
    page: int
    size: int
    pages: int


class TagCount(BaseModel):
    name: str
    count: int


class UploadOut(BaseModel):
    url: str


class FeishuLoginStatusOut(BaseModel):
    status: str
    access_token: str | None = None
    username: str | None = None


class GenealogyData(BaseModel):
    persons: dict[str, Any] = Field(default_factory=dict)
    siblingOrder: dict[str, list[str]] = Field(default_factory=dict)
    spouseOrder: dict[str, list[str]] = Field(default_factory=dict)
    selectedPersonId: str | None = None
    currentTree: str | None = None
    treeNames: dict[str, str] = Field(default_factory=dict)

    @field_validator("persons")
    @classmethod
    def limit_persons(cls, v: dict[str, Any]) -> dict[str, Any]:
        if len(v) > 10000:
            raise ValueError("族谱人物数量过多")
        return v


class GenealogySave(BaseModel):
    data: GenealogyData


class GenealogyImageOut(BaseModel):
    id: str
    personId: str
    url: str
    format: str
    kind: str


class GenealogyOut(BaseModel):
    data: GenealogyData
    images: list[GenealogyImageOut]
