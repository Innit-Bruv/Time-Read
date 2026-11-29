"""Reading briefings exercised through the authenticated HTTP endpoint."""
import json

import httpx
import pytest

from models.content import Content, ReadingSession, Segment
from services.segmenter import segment_content
from services.text_utils import count_words

PATH = "/recommend/briefing"


def save(db_session, title, *paragraphs, **flags):
    with db_session() as db:
        item = Content(
            title=title, url=f"https://example.com/{title.replace(' ', '-').lower()}",
            status="ready", content_type=flags.pop("content_type", "article"), **flags,
        )
        db.add(item)
        db.flush()
        segments = [Segment(content_id=item.id, **values) for values in segment_content("\n\n".join(paragraphs))]
        db.add_all(segments)
        db.flush()
        ids = str(item.id), str(segments[0].id)
        db.commit()
        return ids


@pytest.fixture
def saved_reads(db_session):
    first, first_segment = save(
        db_session, "The city report",
        "The city first replaced old pipes near the station. " * 7,
        "The utility found that locating leaks early reduced water loss. " * 6,
        "The remaining neighbourhoods will use sensors to detect leaks. " * 6,
    )
    second, _ = save(
        db_session, "An island experiment",
        "The island piloted water monitoring in several small towns. " * 6,
        "The island teams found that early detection reduced losses. " * 5,
    )
    return first, second, first_segment


def test_local_brief_fits_budget_brings_multiple_sources_and_leaves_progress_alone(client, saved_reads, db_session):
    first, second, first_segment = saved_reads
    client.post("/session/track", json={
        "segment_id": first_segment, "time_spent": 25, "words_read": 65, "paragraph_end": 1,
    }).raise_for_status()
    response = client.post(PATH, json={"time_budget": 1})
    response.raise_for_status()
    result = response.json()
    passages = {item["id"]: item for item in result["evidence"]}
    assert result["mode"] == "excerpts"
    assert not result["synthesis_available"]
    assert {p["content_id"] for p in passages.values()} == {first, second}
    assert all(p["paragraph_index"] > 0 for p in passages.values() if p["content_id"] == first)
    words = sum(count_words(entry["text"]) for entry in result["entries"])
    assert 0 < words <= 200
    assert result["total_estimated_time"] == words / 200
    for entry in result["entries"]:
        assert entry["kind"] == "excerpt"
        assert passages[entry["evidence_ids"][0]]["text"].startswith(entry["text"])
    with db_session() as db:
        assert db.query(ReadingSession).count() == 1


def test_topic_matches_body_and_next_brief_skips_previous_sources(client, saved_reads, db_session):
    first, second, _ = saved_reads
    save(db_session, "Old water report", "A water audit measured drought over several years.", is_finished=True)
    save(db_session, "Deleted water paper", "A water audit measured drought over several years.", is_deleted=True)
    save(db_session, "Short water update", "A new water survey has been published.", content_type="substack")

    assert client.post(PATH, headers={"Authorization": "Bearer wrong"}, json={"time_budget": 1}).status_code == 401
    assert client.post(PATH, json={"time_budget": 0}).status_code == 422
    assert client.post(PATH, json={"time_budget": 1, "topic": "unrelated"}).status_code == 404
    response = client.post(PATH, json={
        "time_budget": 1, "topic": "water", "content_type": "article", "exclude_content_ids": [first],
    })
    response.raise_for_status()
    assert {p["content_id"] for p in response.json()["evidence"]} == {second}


def test_topic_brief_retrieves_relevant_passages_from_a_mixed_article(client, db_session):
    save(db_session, "Notes from the field",
         "The harbour's lighthouse was powered by a diesel generator until the new repairs.",
         "A different story from the same town concerned the annual bake sale and a missing pie.")
    result = client.post(PATH, json={"time_budget": 1, "topic": "lighthouse", "synthesize": False}).json()
    assert result["evidence"]
    assert all("lighthouse" in passage["text"].lower() for passage in result["evidence"])


def provider_response(data):
    return {"candidates": [{"content": {"parts": [{"text": json.dumps(data)}]}}]}


def citation(passage):
    return {"passage_id": passage["id"], "quote": passage["text"].split(".")[0] + "."}


def provider_payload(body):
    return json.loads(body["contents"][0]["parts"][0]["text"])


def test_default_briefing_drafts_and_reviews_cross_article_connections(client, saved_reads, monkeypatch):
    from services import briefing

    calls = []
    monkeypatch.setenv("GEMINI_API_KEY", "synthetic-test-key")

    def provider(model, operation, body, *, timeout):
        calls.append((model, operation))
        context = provider_payload(body)
        if model == briefing.REVIEW_MODEL:
            assert len(context["proposals"]) == 2
            return provider_response({"supported_ids": [2]})
        assert context["max_words"] == 200
        first, second = context["passages"][:2]
        assert first["source_number"] != second["source_number"]
        quotes = [citation(first), citation(second)]
        return provider_response({"entries": [
            {"kind": "takeaway", "text": "Both studies ran for ten years.", "citations": quotes},
            {"kind": "connection", "text": "Both reports describe using monitoring to detect leaks.", "citations": quotes},
        ]})

    monkeypatch.setattr(briefing, "gemini_request", provider)
    local = client.post(PATH, json={"time_budget": 1, "synthesize": False}).json()
    assert local["mode"] == "excerpts"
    assert local["synthesis_available"]
    assert not calls
    response = client.post(PATH, json={"time_budget": 1})
    response.raise_for_status()
    result = response.json()
    assert result["mode"] == "synthesis"
    assert len(result["entries"]) == 1
    entry = result["entries"][0]
    assert entry["kind"] == "connection"
    assert "ten years" not in entry["text"]
    assert set(entry["evidence_ids"]) == {p["id"] for p in result["evidence"]}
    for passage in result["evidence"]:
        assert entry["evidence_quotes"][passage["id"]] in passage["text"]
    assert calls == [(briefing.DRAFT_MODEL, "generateContent"), (briefing.REVIEW_MODEL, "generateContent")]


@pytest.mark.parametrize("problem", ["invalid citation", "made-up quote", "one-source connection",
                                     "over budget", "timeout", "rejected"])
def test_synthesis_failure_returns_source_excerpts(client, saved_reads, monkeypatch, problem):
    from services import briefing

    monkeypatch.setenv("GEMINI_API_KEY", "synthetic-test-key")

    def provider(model, operation, body, **kwargs):
        if problem == "timeout":
            raise httpx.ReadTimeout("provider unavailable")
        if model == briefing.REVIEW_MODEL:
            return provider_response({"supported_ids": [] if problem == "rejected" else [1]})
        first = provider_payload(body)["passages"][0]
        quote = citation(first)
        if problem == "invalid citation":
            quote["passage_id"] = "phantom-id"
        if problem == "made-up quote":
            quote["quote"] = "The model made this up."
        return provider_response({"entries": [{
            "kind": "connection" if problem == "one-source connection" else "takeaway",
            "text": "A " * 201 if problem == "over budget" else "A specific claim.",
            "citations": [quote],
        }]})

    monkeypatch.setattr(briefing, "gemini_request", provider)
    response = client.post(PATH, json={"time_budget": 1})
    response.raise_for_status()
    result = response.json()
    assert result["mode"] == "excerpts"
    assert all(entry["kind"] == "excerpt" for entry in result["entries"])


def test_synthesizes_a_passage_longer_than_the_output_budget(client, db_session, monkeypatch):
    from services import briefing

    paragraph = "The trial used sensors and " + "checked " * 202 + "every week."
    save(db_session, "Long field record", paragraph)
    assert client.post(PATH, json={"time_budget": 1}).status_code == 404
    monkeypatch.setenv("GEMINI_API_KEY", "synthetic-test-key")

    def provider(model, operation, body, **kwargs):
        if model == briefing.REVIEW_MODEL:
            return provider_response({"supported_ids": [1]})
        first = provider_payload(body)["passages"][0]
        assert count_words(first["text"]) > 200
        return provider_response({"entries": [{
            "kind": "takeaway", "text": "The trial used sensors.",
            "citations": [{"passage_id": first["id"], "quote": "The trial used sensors"}],
        }]})

    monkeypatch.setattr(briefing, "gemini_request", provider)
    response = client.post(PATH, json={"time_budget": 1})
    response.raise_for_status()
    assert response.json()["mode"] == "synthesis"
    assert response.json()["total_estimated_time"] < 1


@pytest.mark.parametrize("primary_error", ["unavailable", "timeout", "permission_denied"])
def test_draft_fallback_only_retries_transient_errors(client, saved_reads, monkeypatch, primary_error):
    from services import briefing

    monkeypatch.setenv("GEMINI_API_KEY", "synthetic-test-key")
    calls = []

    def provider(model, operation, body, *, timeout):
        payload = provider_payload(body)
        calls.append((model, "draft" if "max_words" in payload else "review"))
        if model == briefing.DRAFT_MODEL:
            if primary_error == "timeout":
                raise httpx.ReadTimeout("draft deadline")
            request = httpx.Request("POST", "https://example.com/generateContent")
            status = 503 if primary_error == "unavailable" else 403
            response = httpx.Response(status, request=request)
            response.raise_for_status()
        if "proposals" in payload:
            return provider_response({"supported_ids": [1]})
        return provider_response({"entries": [{
            "kind": "takeaway",
            "text": "Early monitoring can reveal leaks.",
            "citations": [citation(payload["passages"][0])],
        }]})

    monkeypatch.setattr(briefing, "gemini_request", provider)
    response = client.post(PATH, json={"time_budget": 1})
    response.raise_for_status()
    expected_calls = [(briefing.DRAFT_MODEL, "draft")]
    if primary_error == "permission_denied":
        assert response.json()["mode"] == "excerpts"
    else:
        assert response.json()["mode"] == "synthesis"
        expected_calls.extend([(briefing.REVIEW_MODEL, "draft"), (briefing.REVIEW_MODEL, "review")])
    assert calls == expected_calls


def test_guided_session_shares_one_budget_with_cited_unread_originals(client, saved_reads, db_session):
    first, second, first_segment = saved_reads
    save(db_session, "Unrelated report", "An unrelated team studied traffic delays. " * 25)
    client.post("/session/track", json={
        "segment_id": first_segment, "time_spent": 25, "words_read": 65, "paragraph_end": 1,
    }).raise_for_status()

    response = client.post(PATH, json={"time_budget": 2, "topic": "water", "include_reading_route": True})
    response.raise_for_status()
    session = response.json()
    route = session["reading_route"]
    assert session["time_budget"] == 2
    assert 0 < session["total_estimated_time"] <= 1
    assert 0 < route["total_estimated_time"] <= 2 - session["total_estimated_time"]
    assert {item["content_id"] for item in route["items"]} == {first, second}
    assert all(item["paragraph_start"] >= 1 for item in route["items"] if item["content_id"] == first)
    assert {item["content_id"] for item in route["items"]} <= {p["content_id"] for p in session["evidence"]}
    with db_session() as db:
        assert db.query(ReadingSession).count() == 1

    brief_only = client.post(PATH, json={"time_budget": 2, "topic": "water"}).json()
    assert brief_only["reading_route"] is None


def test_guided_session_reclaims_unused_briefing_budget(client, db_session):
    sentence = "The water team checks every valve before the frost. "
    save(db_session, "Valve notes", sentence, "Valve " + "check " * 251 + ".")
    result = client.post(PATH, json={"time_budget": 2, "include_reading_route": True}).json()
    assert result["total_estimated_time"] < 0.1
    assert 1 < result["reading_route"]["total_estimated_time"] < 2
