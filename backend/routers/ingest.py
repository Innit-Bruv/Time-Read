"""Save URLs and uploaded PDFs to the reading library."""
import logging
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

import feedparser
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, UploadFile, File, Form, Query
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from auth import verify_api_key
from db.database import get_db
from models.content import Content
from models.schemas import IngestRequest, IngestResponse, ContentStatusResponse
from services.extractor import PDF_LIMIT, ExtractionError, extract_pdf_bytes, fetch_public, is_x_error_page
from tasks.process_content import mark_failed, process_content_task, run_pipeline, store_extraction

router = APIRouter(dependencies=[Depends(verify_api_key)])
logger = logging.getLogger(__name__)


def _detect_content_type(url: str, source_hint: str | None = None) -> str:
    if source_hint and source_hint.lower() in {
        "twitter_thread", "substack", "article", "pdf_report", "research_paper",
    }:
        return source_hint.lower()
    parsed = urlsplit(url)
    host, path = parsed.hostname or "", parsed.path.lower()
    if host in {"x.com", "twitter.com", "www.x.com", "www.twitter.com", "mobile.twitter.com", "mobile.x.com"}:
        return "article" if "/i/article/" in path else "twitter_thread"
    if host == "substack.com" or host.endswith(".substack.com"):
        return "substack"
    if path.endswith(".pdf"):
        return "pdf_report"
    if host in {"arxiv.org", "www.arxiv.org", "scholar.google.com"}:
        return "research_paper"
    return "article"


def _process_locally(content_id: str) -> None:
    try:
        run_pipeline(content_id)
    except Exception:
        logger.exception("Local processing failed for %s", content_id)
        mark_failed(content_id)


@router.post("/ingest", response_model=IngestResponse, status_code=202)
def ingest_content(req: IngestRequest, background: BackgroundTasks, db: Session = Depends(get_db)):
    """Queue a new URL, restore a deleted one, or retry a failed extraction."""
    def find_existing():
        return db.query(Content).filter(Content.url == req.url).with_for_update().first()

    content = find_existing()
    if not content:
        content = Content(
            title=req.title or "Untitled",
            url=req.url,
            content_type=_detect_content_type(req.url, req.source_hint),
            status="pending",
        )
        db.add(content)
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            content = find_existing()
            if not content:
                raise
        else:
            return _queue_content(db, content, background)

    content.is_deleted = False
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=10)
    last_update = content.updated_at
    if last_update and last_update.tzinfo is None:
        last_update = last_update.replace(tzinfo=timezone.utc)
    stale = content.status in {"pending", "processing"} and last_update and last_update < cutoff
    broken_x_save = content.content_type == "twitter_thread" and is_x_error_page(content.clean_text or "")
    if content.status == "failed" or stale or (content.status == "ready" and broken_x_save):
        content.status = "pending"
        content.error_message = None
        content.updated_at = now
        return _queue_content(db, content, background)

    result = IngestResponse(content_id=content.id, status=content.status, message="Already saved")
    db.commit()
    return result


def _queue_content(db: Session, content: Content, background: BackgroundTasks) -> IngestResponse:
    content_id = content.id
    db.commit()
    try:
        process_content_task.apply_async(args=[str(content_id)], retry=False)
    except Exception:
        logger.warning("Queue unavailable, processing %s in the web service", content_id)
        background.add_task(_process_locally, str(content_id))
    return IngestResponse(content_id=content_id, status="processing", message="Content queued for processing")


@router.post("/upload-pdf", response_model=IngestResponse, status_code=202)
def upload_pdf(file: UploadFile = File(...), title: str = Form(None), db: Session = Depends(get_db)):
    """Extract the upload in the process that received it."""
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported")
    data = file.file.read(PDF_LIMIT + 1)
    if len(data) > PDF_LIMIT:
        raise HTTPException(status_code=400, detail="PDF too large (max 20MB)")
    try:
        result = extract_pdf_bytes(data)
    except ExtractionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    content = Content(
        title=title or file.filename[:-4].replace("_", " "),
        url=f"urn:timeread:pdf:{uuid.uuid4()}",
        content_type="pdf_report",
    )
    db.add(content)
    db.flush()
    store_extraction(db, content, result)
    response = IngestResponse(content_id=content.id, status="ready", message="PDF saved")
    db.commit()
    return response


@router.get("/content/{content_id}/status", response_model=ContentStatusResponse)
def get_content_status(content_id: uuid.UUID, db: Session = Depends(get_db)):
    content = db.get(Content, content_id)
    if not content or content.is_deleted:
        raise HTTPException(status_code=404, detail="Content not found")
    return ContentStatusResponse(
        content_id=content.id,
        status=content.status,
        title=content.title,
        estimated_time=content.estimated_time,
        error_message=content.error_message,
    )


@router.get("/rss")
def read_feed(url: str = Query(max_length=2083)):
    """Preview a public RSS or Atom feed."""
    try:
        response = fetch_public(url, limit=2 * 1024 * 1024)
        feed = feedparser.parse(response.content, response_headers={"content-location": str(response.url)})
    except ExtractionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    entries = [
        {"title": entry.get("title") or entry.link,
         "link": entry.link,
         "pubDate": entry.get("published") or entry.get("updated", "")}
        for entry in feed.entries
        if entry.get("link", "").startswith(("https://", "http://"))
    ]
    if not entries:
        raise HTTPException(status_code=422, detail="No article links found in this feed.")
    return {"entries": entries[:15], "feedTitle": feed.feed.get("title", "")}
