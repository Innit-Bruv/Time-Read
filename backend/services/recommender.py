"""Build time-fitted reading plans at whole-paragraph boundaries."""
import logging
import re
import uuid
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import case, func
from sqlalchemy.orm import load_only, Session

from models.content import Content, ReadingSession, Segment
from services.embedder import EMBEDDING_MODEL, generate_embedding
from services.extractor import is_x_error_page
from services.text_utils import DISPLAY_WPM, count_words, split_paragraphs

logger = logging.getLogger(__name__)
MAX_CHUNK_MINUTES = 10
SECTION_HEADING = re.compile(r"^#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?$")


@dataclass
class Article:
    content: Content
    segments: list[tuple[Segment, int]]
    remaining: list[tuple[Segment, int]]

    @property
    def in_progress(self) -> bool:
        return len(self.remaining) < len(self.segments) or self.remaining[0][1] > 0


def reading_progress(db: Session):
    """One row per segment, retaining the furthest confirmed position."""
    return (
        db.query(
            ReadingSession.segment_id.label("segment_id"),
            func.max(case((ReadingSession.completed.is_(True), 1), else_=0)).label("completed"),
            func.max(ReadingSession.paragraph_end).label("paragraph_end"),
        )
        .group_by(ReadingSession.segment_id)
        .subquery()
    )


def _articles(db: Session, content_ids: list[uuid.UUID] | None = None) -> dict[uuid.UUID, Article]:
    progress = reading_progress(db)
    query = (
        db.query(Content, Segment, progress.c.completed, progress.c.paragraph_end)
        .join(Segment, Segment.content_id == Content.id)
        .outerjoin(progress, progress.c.segment_id == Segment.id)
        .filter(Content.status == "ready", Content.is_deleted.is_(False))
        .options(load_only(Content.title, Content.source, Content.author, Content.content_type, Content.is_finished,
                           Content.cover_image))
        .order_by(Content.created_at, Content.id, Segment.segment_index)
    )
    if content_ids is None:
        query = query.filter(Content.is_finished.is_(False))
    else:
        query = query.filter(Content.id.in_(content_ids))

    articles: dict[uuid.UUID, Article] = {}
    for content, segment, completed, paragraph_end in query:
        if content.content_type == "twitter_thread" and is_x_error_page(segment.text):
            continue
        article = articles.get(content.id)
        if article is None:
            article = articles[content.id] = Article(content, [], [])
        article.segments.append((segment, 0))
        if not completed:
            offset = max(0, paragraph_end or 0)
            if offset < len(split_paragraphs(segment.text)):
                article.remaining.append((segment, offset))
    return articles


def unread_articles(db: Session, content_type: str | None = None) -> list[Article]:
    return [
        article for article in _articles(db).values()
        if article.remaining and (not content_type or article.content.content_type == content_type)
    ]


def _ordered_articles(db: Session, topic: str | None, content_type: str | None) -> list[Article]:
    articles = unread_articles(db, content_type)
    topic_words = set(re.findall(r"\w+", (topic or "").casefold()))
    semantic_rank = {}
    if topic_words and articles:
        ids = [article.content.id for article in articles]
        embedded = db.query(Content.id).filter(
            Content.id.in_(ids), Content.embedding_model == EMBEDDING_MODEL, Content.embedding.isnot(None)
        )
        if embedded.first():
            try:
                embedding = generate_embedding(topic, search_query=True)
            except Exception:
                logger.warning("Topic embedding unavailable, using keyword ranking", exc_info=True)
            else:
                semantic_rank = {
                    content_id: rank
                    for rank, (content_id,) in enumerate(
                        embedded.order_by(Content.embedding.cosine_distance(embedding), Content.id).limit(20)
                    )
                }

    def priority(article: Article) -> tuple:
        content = article.content
        label = f"{content.title} {content.source or ''}".casefold()
        matches = len(topic_words.intersection(re.findall(r"\w+", label)))
        return -matches, semantic_rank.get(content.id, 20), not article.in_progress

    return sorted(articles, key=priority)


def _chunk(segment: Segment, start: int, word_budget: int) -> tuple[int, int] | None:
    words = 0
    end = start
    for paragraph in split_paragraphs(segment.text)[start:]:
        paragraph_words = count_words(paragraph)
        if words + paragraph_words > word_budget:
            break
        words += paragraph_words
        end += 1
    return (end, words) if words else None


def _item(article: Article, segment: Segment, start: int, end: int, words: int) -> dict:
    content = article.content
    return {
        "content_id": content.id,
        "segment_id": segment.id,
        "title": content.title,
        "source": content.source,
        "author": content.author,
        "content_type": content.content_type,
        "estimated_time": words / DISPLAY_WPM,
        "article_total_time": round(sum(seg.word_count for seg, _ in article.segments) / DISPLAY_WPM, 2),
        "segment_index": segment.segment_index,
        "total_segments": len(article.segments),
        "is_continuation": segment.segment_index > 0 or start > 0,
        "paragraph_start": start,
        "paragraph_end": end if end < len(split_paragraphs(segment.text)) else None,
    }


def _pack(items: list[dict]) -> dict:
    return {
        "session_id": uuid.uuid4(),
        "total_estimated_time": round(sum(item["estimated_time"] for item in items), 3),
        "items": items,
    }


def _single_read(article: Article, budget: int) -> tuple[dict | None, int]:
    paragraphs_by_segment = [(segment, start, split_paragraphs(segment.text)) for segment, start in article.remaining]
    remaining_words = sum(count_words(p) for _, start, paragraphs in paragraphs_by_segment for p in paragraphs[start:])
    contiguous = all(
        previous.segment_index + 1 == current.segment_index and not start
        for (previous, _, _), (current, start, _) in zip(paragraphs_by_segment, paragraphs_by_segment[1:])
    )
    if not contiguous or remaining_words <= 0:
        return None, 0

    opening = ""
    selected: list[dict] = []
    stop = None
    words = 0
    fence = ""
    for segment, start, paragraphs in paragraphs_by_segment:
        portion = 0
        for index, paragraph in enumerate(paragraphs):
            heading = SECTION_HEADING.fullmatch(paragraph) if not fence else None
            for line in paragraph.splitlines():
                marker = re.match(r"^\s{0,3}(`{3,}|~{3,})", line)
                if marker and (not fence or marker[1][0] == fence[0]):
                    fence = "" if fence else marker[1]
            if index < start:
                continue
            if not opening and not fence and not heading and not paragraph.startswith(("![", "```", "~~~")):
                preview = re.sub(r"!?\[([^\]]+)\]\([^)]*\)", r"\1", paragraph)
                preview = re.sub(r"\*\*|__|~~|`", "", preview).lstrip("> ").split()
                if len(preview) >= 8:
                    opening = " ".join(preview[:34]) + ("…" if len(preview) > 34 else "")
            if heading and words >= budget / 2:
                items = [*selected, _item(article, segment, start, index, portion)] if portion else selected.copy()
                stop = {"plan": _pack(items), "next_heading": heading[1]}
            count = count_words(paragraph)
            if words + count > budget:
                if not stop:
                    return None, remaining_words
                return {**stop, "resume": article.in_progress, "opening": opening}, remaining_words
            portion += count
            words += count
        if portion:
            selected.append(_item(article, segment, start, len(paragraphs), portion))

    if not selected:
        return None, remaining_words
    return {"plan": _pack(selected), "resume": article.in_progress, "opening": opening}, remaining_words


def reading_picks(db: Session, time_budget: float) -> dict:
    """Return a small set of single reads with a complete ending or an explicit section break."""
    budget = int(Decimal(str(time_budget)) * DISPLAY_WPM)
    scored = []
    full_lengths = []
    for index, article in enumerate(unread_articles(db)):
        candidate, length = _single_read(article, budget)
        if length:
            full_lengths.append(length)
        if not candidate:
            continue
        candidate["cover_image"] = article.content.cover_image
        minutes = candidate["plan"]["total_estimated_time"]
        closes = not candidate.get("next_heading")
        substantial = minutes >= min(2, time_budget / 2)
        if closes and substantial:
            tier = 0 if candidate["resume"] else 1
        else:
            tier = 3 if closes else 2
        scored.append((tier, -minutes, -index, candidate))

    ordered = sorted(scored)
    quick_finish = next((
        pick for _, _, _, pick in ordered[1:]
        if pick["resume"] and not pick.get("next_heading") and pick["plan"]["total_estimated_time"] <= 2
    ), None)
    return {
        "picks": [candidate for _, _, _, candidate in ordered[:3]],
        "rediscovered": max(ordered[1:], key=lambda row: row[2])[3] if len(ordered) > 1 else None,
        "quick_finish": quick_finish,
        "shortest_full_minutes": min(full_lengths) / DISPLAY_WPM if full_lengths else None,
    }


def generate_pack(db: Session, time_budget: float, topic: str | None = None, content_type: str | None = None) -> dict:
    """List one candidate per article for the custom pack picker."""
    items = []
    cap = int(Decimal(str(min(time_budget, MAX_CHUNK_MINUTES))) * DISPLAY_WPM)
    for article in _ordered_articles(db, topic, content_type):
        segment, start = article.remaining[0]
        chunk = _chunk(segment, start, cap)
        if chunk is None:
            # Keep oversized articles visible in the picker. The actual session
            # skips them when their next paragraph cannot fit.
            end, words = start + 1, count_words(split_paragraphs(segment.text)[start])
        else:
            end, words = chunk
        items.append(_item(article, segment, start, end, words))
    return _pack(items)


def _fit_article(article: Article, word_budget: int) -> tuple[list[dict], int]:
    items = []
    words_left = word_budget
    for segment, start in article.remaining:
        chunk = _chunk(segment, start, words_left)
        if not chunk:
            break
        end, words = chunk
        item = _item(article, segment, start, end, words)
        items.append(item)
        words_left -= words
        if item["paragraph_end"] is not None or not words_left:
            break
    return items, word_budget - words_left


def auto_pack(db: Session, time_budget: float, topic: str | None = None, content_type: str | None = None) -> dict:
    """Fill the available time without exceeding it or skipping ahead in an article."""
    items = []
    words_left = int(Decimal(str(time_budget)) * DISPLAY_WPM)
    for article in _ordered_articles(db, topic, content_type):
        excerpts, words = _fit_article(article, words_left)
        items.extend(excerpts)
        words_left -= words
        if not words_left:
            break
    return _pack(items)


def reading_route(db: Session, source_ids: list[uuid.UUID], words_left: int) -> dict:
    """Use up to two cited articles, in briefing order, from their unread positions."""
    items = []
    if words_left <= 0:
        return _pack(items)
    articles = _articles(db, source_ids)
    picked = 0
    for content_id in dict.fromkeys(source_ids):
        article = articles.get(content_id)
        if not article or not article.remaining or article.content.is_finished:
            continue
        excerpts, words = _fit_article(article, words_left)
        if not excerpts:
            continue
        items.extend(excerpts)
        words_left -= words
        picked += 1
        if not words_left or picked == 2:
            break
    return _pack(items)


def manual_pack(db: Session, content_ids: list[uuid.UUID], time_budget: float) -> dict:
    """Give each available selection a share of the session time."""
    articles = _articles(db, content_ids)
    selections = [
        article for content_id in dict.fromkeys(content_ids)
        if (article := articles.get(content_id)) and article.remaining and not article.content.is_finished
    ]
    items = []
    words_left = int(Decimal(str(time_budget)) * DISPLAY_WPM)
    for index, article in enumerate(selections):
        excerpts, words = _fit_article(article, words_left // (len(selections) - index))
        items.extend(excerpts)
        words_left -= words
    return _pack(items)


def article_pack(db: Session, content_id: uuid.UUID, resume: bool, include_context: bool = False) -> dict:
    """Open a saved article at its furthest position, or reread a finished article."""
    article = _articles(db, [content_id]).get(content_id)
    if not article:
        return _pack([])
    resuming = resume and not article.content.is_finished and bool(article.remaining)
    segments = article.remaining if resuming and not include_context else article.segments
    unread = {segment.id: start for segment, start in article.remaining} if resuming and include_context else {}
    resume_positions = {}
    items = []
    for segment, start in segments:
        paragraphs = split_paragraphs(segment.text)
        words = sum(count_words(paragraph) for paragraph in paragraphs[start:])
        items.append(_item(article, segment, start, len(paragraphs), words))
        if resuming and include_context:
            position = unread.get(segment.id, len(paragraphs))
            if position:
                resume_positions[segment.id] = position
    pack = _pack(items)
    if include_context:
        pack["resume_positions"] = resume_positions
    return pack
