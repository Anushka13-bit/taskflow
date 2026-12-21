from datetime import date, datetime, timezone
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Priority = Literal["low", "medium", "high"]
Status = Literal["pending", "in_progress", "completed"]


def _clean_title(v: str) -> str:
    v = v.strip()
    if not v:
        raise ValueError("title must not be blank")
    return v


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=2000)
    priority: Priority = "medium"
    status: Status = "pending"
    due_date: Optional[date] = None

    _title = field_validator("title")(_clean_title)


class TaskUpdate(BaseModel):
    """Partial update: only fields that are sent are changed."""
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    description: Optional[str] = Field(default=None, max_length=2000)
    priority: Optional[Priority] = None
    status: Optional[Status] = None
    due_date: Optional[date] = None  # send null explicitly to clear it

    @field_validator("title")
    @classmethod
    def _title(cls, v):
        return v if v is None else _clean_title(v)

    @model_validator(mode="after")
    def _no_null_required_fields(self):
        for f in ("title", "description", "priority", "status"):
            if f in self.model_fields_set and getattr(self, f) is None:
                raise ValueError(f"{f} cannot be null")
        return self


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: str
    priority: Priority
    status: Status
    due_date: Optional[date]
    created_at: datetime
    updated_at: datetime

    @field_validator("created_at", "updated_at")
    @classmethod
    def _assume_utc(cls, v: datetime) -> datetime:
        # SQLite returns naive datetimes; we always store UTC.
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)


class Stats(BaseModel):
    total: int
    pending: int
    in_progress: int
    completed: int
