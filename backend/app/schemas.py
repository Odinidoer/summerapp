from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class LoginRequest(BaseModel):
    username: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    username: str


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
