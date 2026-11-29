"""Process queued URLs and persist their readable excerpts."""
import logging
import os
import uuid

from celery import Celery
from sqlalchemy.orm import Session

from db.database import SessionLocal
from models.content import Content, Segment
from services.embedder import EMBEDDING_MODEL, generate_embedding
from services.extractor import ExtractionError, fetch_and_extract
from services.segmenter import segment_content
from services.text_utils import DISPLAY_WPM

logger = logging.getLogger(__name__)
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")
celery_app = Celery("timeread", broker=REDIS_URL)
celery_app.conf.update(
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    task_ignore_result=True,
    broker_connection_timeout=2,
    broker_transport_options={"socket_connect_timeout": 2, "socket_timeout": 2},
)


def store_extraction(db: Session, content: Content, result: dict) -> None:
    """Store text and segments in the caller's transaction."""
    segments = segment_content(result["clean_text"])
    if not segments or not sum(segment["word_count"] for segment in segments):
        raise ExtractionError("extraction_failed: no readable text")

    content.clean_text = result["clean_text"]
    content.word_count = sum(segment["word_count"] for segment in segments)
    content.estimated_time = round(content.word_count / DISPLAY_WPM, 3)
    for field in ("title", "author", "source", "cover_image", "publish_date"):
        if result.get(field):
            setattr(content, field, result[field])

    db.query(Segment).filter(Segment.content_id == content.id).delete()
    for segment in segments:
        db.add(Segment(content_id=content.id, **segment))

    content.embedding = None
    if os.getenv("GEMINI_API_KEY", "").strip():
        try:
            excerpt = " ".join(content.clean_text.split()[:1200])
            content.embedding = generate_embedding(f"{content.title}\\n\\n{excerpt}")
            content.embedding_model = EMBEDDING_MODEL
        except Exception:
            logger.warning("Embedding unavailable for %s", content.id, exc_info=True)

    content.status = "ready"
    content.error_message = None


def run_pipeline(content_id: str) -> None:
    with SessionLocal() as db:
        content = db.query(Content).filter(Content.id == uuid.UUID(content_id)).with_for_update().first()
        if not content or content.status not in {"pending", "processing"}:
            return
        try:
            result = fetch_and_extract(content.url, content.content_type)
            store_extraction(db, content, result)
        except ExtractionError as exc:
            content.status = "failed"
            content.error_message = str(exc)
        db.commit()


def mark_failed(content_id: str, detail: str = "Processing failed. Save this URL again to retry.") -> None:
    with SessionLocal() as db:
        content = db.query(Content).filter(Content.id == uuid.UUID(content_id)).with_for_update().first()
        if content and content.status in {"pending", "processing"}:
            content.status = "failed"
            content.error_message = detail
            db.commit()


@celery_app.task(bind=True, max_retries=3)
def process_content_task(self, content_id: str) -> None:
    try:
        run_pipeline(content_id)
    except Exception as exc:
        if self.request.retries >= self.max_retries:
            mark_failed(content_id)
        raise self.retry(exc=exc, countdown=10 * (2 ** self.request.retries))
