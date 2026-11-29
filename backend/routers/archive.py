"""List saved reads, including processing status and reading progress."""
from collections import defaultdict

from fastapi import APIRouter, Depends, Query
from sqlalchemy import case, exists, func, select
from sqlalchemy.orm import Session

from auth import verify_api_key
from db.database import get_db
from models.content import Content, Segment
from models.schemas import ArchiveItem, ArchiveResponse
from services.extractor import is_x_error_page
from services.recommender import reading_progress
from services.text_utils import count_words, split_paragraphs

router = APIRouter(dependencies=[Depends(verify_api_key)])


@router.get("/archive", response_model=ArchiveResponse)
def get_archive(
    search: str = Query(default=""),
    content_type: str = Query(default=""),
    sort: str = Query(default="recent"),
    hide_finished: bool = Query(default=True),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=20, ge=1, le=200),
    db: Session = Depends(get_db),
):
    progress = reading_progress(db)
    archived = db.query(Content).filter(Content.is_deleted.is_(False))
    has_segments = exists().where(Segment.content_id == Content.id)
    has_unread = (
        select(Segment.id)
        .select_from(Segment)
        .outerjoin(progress, progress.c.segment_id == Segment.id)
        .where(Segment.content_id == Content.id, func.coalesce(progress.c.completed, 0) == 0)
        .exists()
    )
    if hide_finished:
        archived = archived.filter(Content.is_finished.is_(False), ~has_segments | has_unread)

    if search:
        archived = archived.filter(Content.title.icontains(search, autoescape=True) |
                                   Content.clean_text.icontains(search, autoescape=True))
    if content_type:
        archived = archived.filter(Content.content_type == content_type)

    total = archived.count()
    if sort == "unread":
        archived = archived.order_by(
            case((Content.is_finished.is_(True) | (has_segments & ~has_unread), 1), else_=0),
            Content.created_at.asc(),
        )
    else:
        archived = archived.order_by(Content.created_at.asc() if sort == "oldest" else Content.created_at.desc())
    contents = archived.order_by(Content.id).offset((page - 1) * limit).limit(limit).all()

    word_counts: dict = defaultdict(int)
    read_counts: dict = defaultdict(int)
    if contents:
        rows = (
            db.query(Segment.content_id, Segment.word_count, progress.c.completed, progress.c.paragraph_end,
                     case((progress.c.paragraph_end > 0, Segment.text), else_=None))
            .outerjoin(progress, progress.c.segment_id == Segment.id)
            .filter(Segment.content_id.in_([content.id for content in contents]))
        )
        for content_id, words, completed, paragraph_end, text in rows:
            word_counts[content_id] += words
            if completed:
                read_counts[content_id] += words
            elif paragraph_end and text:
                read_counts[content_id] += min(words, sum(map(count_words, split_paragraphs(text)[:paragraph_end])))

    items = []
    for content in contents:
        broken_x_save = (content.status == "ready" and content.content_type == "twitter_thread"
                         and is_x_error_page(content.clean_text or ""))
        words = word_counts[content.id]
        completion = 100 if content.is_finished else round(100 * read_counts[content.id] / words, 1) if words else 0
        items.append(ArchiveItem(
            content_id=content.id,
            title=content.title,
            source=content.source,
            url=content.url if content.url.startswith(("https://", "http://")) else None,
            content_type=content.content_type,
            status="failed" if broken_x_save else content.status,
            estimated_time=0 if broken_x_save else content.estimated_time or 0,
            created_at=content.created_at,
            completion_percent=0 if broken_x_save else completion,
            error_message="X returned an error page. Retry to fetch the original." if broken_x_save else content.error_message,
        ))
    return ArchiveResponse(items=items, total=total, page=page, limit=limit)
