"""Exercise saving, packing, tracking and browsing through the real HTTP routes."""
from datetime import datetime, timedelta, timezone
import uuid
from unittest.mock import Mock

import pytest

from models.content import Content, Segment, UserStats
from services.extractor import ExtractionError
from services.text_utils import count_words, split_paragraphs


def paragraphs(*sizes):
    return "\n\n".join(" ".join(f"p{index}w{word}" for word in range(size)) for index, size in enumerate(sizes))


@pytest.fixture
def article(db_session):
    created_at = datetime(2025, 1, 1, tzinfo=timezone.utc)
    count = 0

    def create(title, *texts, **fields):
        nonlocal count
        count += 1
        with db_session() as db:
            content = Content(title=title, url=f"https://example.com/{count}", status="ready",
                              created_at=created_at + timedelta(days=count),
                              content_type=fields.pop("content_type", "article"), **fields)
            db.add(content)
            db.flush()
            ids = []
            for index, text in enumerate(texts):
                words = count_words(text)
                segment = Segment(content_id=content.id, segment_index=index, text=text,
                                  word_count=words, estimated_time=words / 200)
                db.add(segment)
                db.flush()
                ids.append(str(segment.id))
            content_id = str(content.id)
            db.commit()
            return content_id, ids

    return create


def test_authentication_and_request_validation(client):
    assert client.get("/archive", headers={"Authorization": "Bearer invalid"}).status_code == 401
    assert client.get("/health", headers={"Authorization": ""}).status_code == 200
    assert client.post("/ingest", json={"url": "invalid"}).status_code == 422
    assert client.post("/recommend", json={}).status_code == 422
    assert client.post("/recommend/auto-pack", json={"time_budget": 0}).status_code == 422
    assert client.post("/session/manual", json={"time_budget": 5, "content_ids": []}).status_code == 400
    assert client.post("/session/track", json={"segment_id": "invalid", "time_spent": 0, "words_read": 0}).status_code == 422
    assert client.get("/content/not-a-uuid/status").status_code == 422
    assert client.get(f"/content/{uuid.uuid4()}/status").status_code == 404
    assert client.get("/archive?limit=201").status_code == 422
    assert client.get("/archive?page=0").status_code == 422


def test_ingest_queue_and_duplicate_use_same_record(client, monkeypatch):
    from tasks import process_content

    publish = Mock()
    monkeypatch.setattr(process_content.process_content_task, "apply_async", publish)
    first = client.post("/ingest", json={"url": "https://example.com/a"})
    duplicate = client.post("/ingest", json={"url": "https://example.com/a"})
    assert first.status_code == duplicate.status_code == 202
    assert first.json()["content_id"] == duplicate.json()["content_id"]
    assert duplicate.json()["message"] == "Already saved"
    publish.assert_called_once()


def test_x_error_saved_as_ready_is_hidden_from_reading_and_can_retry(client, article, monkeypatch):
    from tasks import process_content

    shell = ("We've detected that JavaScript is disabled in this browser. "
             "Please use a supported browser to continue using x.com.")
    item_id, (segment_id,) = article("Broken X save", shell, clean_text=shell, content_type="twitter_thread")
    record = client.get("/archive").json()["items"][0]
    assert record["status"] == "failed"
    assert client.get(f"/content/{item_id}/segment/{segment_id}").status_code == 409
    assert client.post("/recommend/auto-pack", json={"time_budget": 5}).status_code == 404

    def process(*, args, retry):
        process_content.run_pipeline(args[0])

    monkeypatch.setattr(process_content.process_content_task, "apply_async", process)
    monkeypatch.setattr(process_content, "fetch_and_extract", lambda *_: {
        "title": "Recovered X article",
        "clean_text": "This is the real article.",
    })
    response = client.post("/ingest", json={"url": record["url"]})
    assert response.json()["content_id"] == item_id
    reopened = client.get(f"/content/{item_id}/segments").json()["items"][0]
    loaded = client.get(f"/content/{item_id}/segment/{reopened['segment_id']}").json()
    assert loaded["text"] == "This is the real article."


def test_failed_ingest_can_retry_and_restore_preserves_segments(client, monkeypatch):
    from tasks import process_content

    monkeypatch.setattr(process_content.process_content_task, "apply_async", Mock(side_effect=OSError))
    text = paragraphs(200, 200)
    fetch = Mock(side_effect=[ExtractionError("Source unavailable"), {"clean_text": text, "title": "Recovered"}])
    monkeypatch.setattr(process_content, "fetch_and_extract", fetch)
    data = {"url": "https://example.com/retry"}
    first = client.post("/ingest", json=data)
    content_id = first.json()["content_id"]
    status_url = f"/content/{content_id}/status"
    assert client.get(status_url).json()["status"] == "failed"
    assert client.post("/ingest", json=data).json()["content_id"] == content_id
    assert client.get(status_url).json()["status"] == "ready"

    segment_id = client.get(f"/content/{content_id}/segments").json()["items"][0]["segment_id"]
    assert client.delete(f"/content/{content_id}").status_code == 200
    assert client.get(f"/content/{content_id}/segment/{segment_id}").status_code == 404
    assert client.post("/ingest", json=data).json()["status"] == "ready"
    assert client.get(f"/content/{content_id}/segment/{segment_id}").json()["text"] == text
    assert fetch.call_count == 2


def test_pdf_upload_is_ready_without_a_worker(client, monkeypatch):
    from routers import ingest

    monkeypatch.setattr(ingest, "extract_pdf_bytes", lambda data: {"clean_text": paragraphs(150)})
    response = client.post("/upload-pdf", files={"file": ("test.pdf", b"%PDF", "application/pdf")})
    assert response.status_code == 202
    data = response.json()
    assert data["status"] == "ready"
    segments = client.get(f'/content/{data["content_id"]}/segments').json()["items"]
    assert len(segments) == 1


def test_auto_pack_skips_oversized_paragraph_and_uses_exact_total(client, article):
    article("Too long", paragraphs(300))
    best, _ = article("Fits", paragraphs(121, 101))
    short, _ = article("Shorter", paragraphs(78))
    pack = client.post("/recommend/auto-pack", json={"time_budget": 1}).json()
    assert [item["content_id"] for item in pack["items"]] == [best, short]
    assert pack["items"][0]["paragraph_end"] == 1
    assert pack["total_estimated_time"] == 0.995

    for item in pack["items"]:
        data = client.get(f'/content/{item["content_id"]}/segment/{item["segment_id"]}').json()
        text = split_paragraphs(data["text"])[item["paragraph_start"]:item["paragraph_end"]]
        assert item["estimated_time"] == sum(map(count_words, text)) / 200


def test_auto_pack_uses_multiple_segments_of_one_article(client, article):
    _, segments = article("Multi-part", paragraphs(500, 500), paragraphs(200, 200))
    pack = client.post("/recommend/auto-pack", json={"time_budget": 6}).json()
    assert [item["segment_id"] for item in pack["items"]] == segments
    assert pack["items"][1]["paragraph_end"] == 1
    assert pack["total_estimated_time"] == 6


def test_reading_picks_offer_one_whole_read_and_omit_unmarked_cutoffs(client, article):
    long, _ = article("No section breaks", paragraphs(650, 550))
    short, _ = article("A complete piece", paragraphs(350, 300))
    result = client.get("/recommend/picks?time_budget=5").json()
    assert result["shortest_full_minutes"] == 3.25
    assert len(result["picks"]) == 1 and result["rediscovered"] is None
    pick = result["picks"][0]
    assert {item["content_id"] for item in pick["plan"]["items"]} == {short}
    assert pick["plan"]["total_estimated_time"] == 3.25
    assert pick["plan"]["items"][0]["paragraph_start"] == 0
    assert not pick["resume"] and pick["next_heading"] is None
    assert long != short
    assert client.get("/recommend/picks?time_budget=1").json() == {
        "picks": [], "shortest_full_minutes": 3.25, "rediscovered": None, "quick_finish": None,
    }


def test_reading_picks_stop_before_heading_and_resume_the_next_section(client, article):
    content, (first, second) = article(
        "An essay in two parts",
        paragraphs(300, 300),
        "## What happened next\n\n" + paragraphs(300, 350),
    )
    result = client.get("/recommend/picks?time_budget=5").json()["picks"][0]
    assert result["next_heading"] == "What happened next"
    assert [item["segment_id"] for item in result["plan"]["items"]] == [first]
    assert result["plan"]["total_estimated_time"] == 3
    assert client.post("/session/track", json={
        "segment_id": first, "paragraph_end": 2, "words_read": 600, "time_spent": 150,
    }).status_code == 200
    article("A new piece", paragraphs(400, 400))
    result = client.get("/recommend/picks?time_budget=5").json()
    pick = result["picks"][0]
    assert pick["resume"] and pick["next_heading"] is None
    assert {item["content_id"] for item in pick["plan"]["items"]} == {content}
    assert pick["plan"]["items"][0]["segment_id"] == second
    assert pick["plan"]["items"][0]["paragraph_start"] == 0


def test_reading_position_is_monotonic_across_topic_manual_and_archive(client, article, db_session):
    content, (first, second) = article("Space newsletter", paragraphs(100, 100, 100), paragraphs(200), content_type="substack")
    article("Space article", paragraphs(200))

    with db_session() as db:
        db.add(UserStats(id=1))
        db.commit()

    def track(segment_id, end):
        return client.post("/session/track", json={"segment_id": segment_id, "paragraph_end": end,
                                                   "words_read": 100, "time_spent": 30})

    assert track(first, 2).status_code == 200
    assert track(first, 1).status_code == 200
    assert track(first, 4).status_code == 422

    candidates = client.post("/recommend", json={"query": "1 minute of substack about space"}).json()["items"]
    assert [i["content_id"] for i in candidates] == [content]
    assert candidates[0]["paragraph_start"] == 2

    manual = client.post("/session/manual", json={"content_ids": [content, content], "time_budget": 0.5}).json()
    assert len(manual["items"]) == 1
    assert manual["items"][0]["segment_id"] == first
    assert manual["items"][0]["paragraph_start"] == 2
    assert manual["items"][0]["paragraph_end"] is None

    assert track(first, 3).status_code == 200
    resumed = client.get(f"/content/{content}/segments?resume=true").json()
    assert [i["segment_id"] for i in resumed["items"]] == [second]
    assert track(second, 1).status_code == 200
    assert client.post("/recommend/auto-pack", json={"time_budget": 1, "content_type": "substack"}).status_code == 404
    assert len(client.get(f"/content/{content}/segments?resume=true").json()["items"]) == 2
    with db_session() as db:
        assert db.get(UserStats, 1).total_words == 400


def test_whole_article_context_keeps_completed_sections_and_resume_offsets(client, article):
    content, (first, second, third) = article("Long read", paragraphs(100, 100), paragraphs(120, 100), paragraphs(30))
    for segment_id, end in [(first, 2), (second, 1)]:
        result = client.post("/session/track", json={
            "segment_id": segment_id, "paragraph_end": end, "time_spent": 30, "words_read": 100,
        })
        assert result.status_code == 200

    path = f"/content/{content}/segments"
    resumed = client.get(f"{path}?resume=true").json()
    assert [item["segment_id"] for item in resumed["items"]] == [second, third]
    assert [item["paragraph_start"] for item in resumed["items"]] == [1, 0]
    assert "resume_positions" not in resumed

    with_context = client.get(f"{path}?resume=true&include_context=true").json()
    assert [item["segment_id"] for item in with_context["items"]] == [first, second, third]
    assert [item["paragraph_start"] for item in with_context["items"]] == [0, 0, 0]
    assert with_context["resume_positions"] == {first: 2, second: 1}

    assert client.post(f"/content/{content}/finish").status_code == 200
    reopened = client.get(f"{path}?resume=true&include_context=true").json()
    assert reopened["resume_positions"] == {}
    assert [item["segment_id"] for item in reopened["items"]] == [first, second, third]


def test_archive_filters_paginates_and_shows_partial_progress(client, article):
    _, (first,) = article("Earlier", paragraphs(100, 300))
    latest, _ = article("Later", paragraphs(200))
    response = client.post("/session/track", json={"segment_id": first, "paragraph_end": 1,
                                                 "words_read": 100, "time_spent": 30})
    assert response.status_code == 200
    page = client.get("/archive?limit=1").json()
    assert page["total"] == 2 and page["items"][0]["content_id"] == latest
    older = client.get("/archive?limit=1&page=2").json()["items"][0]
    assert older["completion_percent"] == 25
    assert client.get("/archive?search=earlier").json()["total"] == 1

    assert client.post(f"/content/{latest}/finish").status_code == 200
    assert client.get("/archive").json()["total"] == 1
    assert client.get("/archive?hide_finished=false").json()["items"][0]["completion_percent"] == 100


def test_rss_preview_parses_public_entries(client, monkeypatch):
    import httpx
    from routers import ingest

    url = "https://example.com/feed.xml"
    xml = b"""<rss version="2.0"><channel><title>Test feed</title>
      <item><title>First article</title><link>https://example.com/read</link></item>
      <item><title>Non-web link</title><link>mailto:owner@example.com</link></item>
    </channel></rss>"""
    monkeypatch.setattr(ingest, "fetch_public", lambda *_args, **_kwargs: httpx.Response(
        200, content=xml, request=httpx.Request("GET", url)
    ))
    response = client.get("/rss", params={"url": url})
    assert response.status_code == 200
    assert response.json() == {
        "feedTitle": "Test feed",
        "entries": [{"title": "First article", "link": "https://example.com/read", "pubDate": ""}],
    }


def test_saving_a_stalled_url_requeues_the_same_record(client, db_session, monkeypatch):
    from tasks import process_content

    with db_session() as db:
        saved = Content(title="Stalled", url="https://example.com/stalled", content_type="article",
                        status="processing", updated_at=datetime.now(timezone.utc) - timedelta(minutes=30))
        db.add(saved)
        db.flush()
        content_id = str(saved.id)
        db.commit()

    publish = Mock()
    monkeypatch.setattr(process_content.process_content_task, "apply_async", publish)
    result = client.post("/ingest", json={"url": "https://example.com/stalled"}).json()
    assert result["content_id"] == content_id
    assert client.get(f"/content/{content_id}/status").json()["status"] == "pending"
    publish.assert_called_once_with(args=[content_id], retry=False)
