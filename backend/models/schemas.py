"""Pydantic schemas for API request/response validation."""
import uuid
from datetime import datetime
from typing import Annotated, Literal, Optional
from pydantic import BaseModel, Field, HttpUrl, field_validator

TimeBudget = Annotated[float, Field(ge=0.005, le=1440, allow_inf_nan=False)]


# --- Ingest ---

class IngestRequest(BaseModel):
    url: str

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        url = HttpUrl(value)
        if url.username or url.password:
            raise ValueError("Article URLs must not contain credentials")
        return str(url)

    title: Optional[str] = None
    source_hint: Optional[str] = None


class IngestResponse(BaseModel):
    content_id: uuid.UUID
    status: str
    message: str


# --- Recommend ---

class RecommendRequest(BaseModel):
    query: Optional[str] = None
    time_budget: Optional[TimeBudget] = None
    topic: Optional[str] = None
    content_type: Optional[str] = None


class RecommendItem(BaseModel):
    content_id: uuid.UUID
    segment_id: uuid.UUID
    title: str
    source: Optional[str]
    author: Optional[str]
    content_type: str
    estimated_time: float             # time for this chunk/segment — used for session planning
    article_total_time: Optional[float] = None  # full article reading time — shown in selection pane
    segment_index: int
    total_segments: int
    is_continuation: bool
    paragraph_start: int = 0          # paragraph index to start reading from (0 = beginning)
    paragraph_end: Optional[int] = None  # paragraph index to stop at (exclusive); None = full segment


class RecommendResponse(BaseModel):
    session_id: uuid.UUID
    total_estimated_time: float
    items: list[RecommendItem]


class ArticleReadingPlan(RecommendResponse):
    resume_positions: dict[uuid.UUID, int] = Field(default_factory=dict)


# --- Content / Segment ---

class SegmentResponse(BaseModel):
    segment_id: uuid.UUID
    content_id: uuid.UUID
    title: str
    author: Optional[str]
    source: Optional[str]
    url: str
    content_type: str
    segment_index: int
    total_segments: int
    estimated_time: float
    text: str
    word_count: int
    cover_image: Optional[str] = None
    publish_date: Optional[datetime] = None


# --- Session Tracking ---

class TrackRequest(BaseModel):
    segment_id: uuid.UUID
    time_spent: float = Field(ge=0, allow_inf_nan=False)  # seconds
    words_read: int = Field(ge=0)
    completed: bool = False
    paragraph_end: Optional[int] = Field(default=None, ge=0)  # exclusive


class TrackResponse(BaseModel):
    ok: bool


# --- Archive ---

class ArchiveItem(BaseModel):
    content_id: uuid.UUID
    title: str
    source: Optional[str]
    content_type: str
    estimated_time: float
    status: str
    created_at: datetime
    completion_percent: float = 0
    url: Optional[str] = None
    error_message: Optional[str] = None


class ArchiveResponse(BaseModel):
    items: list[ArchiveItem]
    total: int
    page: int
    limit: int


# --- Status ---

class ContentStatusResponse(BaseModel):
    content_id: uuid.UUID
    status: str
    title: Optional[str]
    estimated_time: Optional[float]
    error_message: Optional[str]


# --- LLM Parser ---

class ParsedQuery(BaseModel):
    time_budget: Optional[float] = None
    topic: Optional[str] = None
    content_type: Optional[str] = None


# --- Manual Session ---

class ManualSessionRequest(BaseModel):
    content_ids: list[uuid.UUID]
    time_budget: TimeBudget  # minutes


# --- Auto Pack ---

class AutoPackRequest(BaseModel):
    time_budget: TimeBudget
    topic: Optional[str] = None
    content_type: Optional[str] = None


class ReadingPick(BaseModel):
    plan: RecommendResponse
    resume: bool
    opening: str
    next_heading: str | None = None
    cover_image: str | None = None


class ReadingPicks(BaseModel):
    picks: list[ReadingPick]
    shortest_full_minutes: float | None = None
    rediscovered: ReadingPick | None = None
    quick_finish: ReadingPick | None = None


class BriefingRequest(BaseModel):
    time_budget: Annotated[float, Field(ge=1, le=120, allow_inf_nan=False)]
    topic: Optional[str] = Field(default=None, max_length=200)
    content_type: Optional[str] = Field(default=None, max_length=50)
    synthesize: bool = True
    include_reading_route: bool = False
    exclude_content_ids: list[uuid.UUID] = Field(default_factory=list, max_length=60)


class BriefingPassage(BaseModel):
    id: str
    content_id: uuid.UUID
    title: str
    source: Optional[str]
    segment_index: int
    paragraph_index: int
    text: str


class BriefingEntry(BaseModel):
    kind: Literal["excerpt", "takeaway", "connection", "tension"]
    text: str
    evidence_ids: list[str]
    evidence_quotes: dict[str, str] = Field(default_factory=dict)


class BriefingResponse(BaseModel):
    mode: Literal["excerpts", "synthesis"]
    synthesis_available: bool
    time_budget: float
    total_estimated_time: float
    entries: list[BriefingEntry]
    evidence: list[BriefingPassage]
    reading_route: Optional[RecommendResponse] = None
