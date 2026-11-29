"""LLM query parser — converts natural language to structured params.

Uses an optional Gemini parser with a local fallback.
"""
import os
import re
import json
import logging
from typing import Optional
from services.embedder import gemini_request

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are a query parser for a reading app.
Extract time_budget (minutes), topic, and content_type from the user's message.
content_type must be one of: twitter_thread, substack, article, pdf_report, or null.
Return ONLY valid JSON. No explanation.

Example:
Input: "20 minutes of AI Substack"
Output: {"time_budget": 20, "topic": "AI", "content_type": "substack"}"""


def parse_query(query: str) -> dict:
    """Parse a natural language query into structured parameters.

    Tries LLM first, falls back to regex on failure.

    Returns:
        dict with keys: time_budget, topic, content_type (any can be None)
    """
    # Try LLM first
    if os.getenv("GEMINI_API_KEY", "").strip():
        try:
            result = _llm_parse(query)
            if result:
                return result
        except Exception as e:
            logger.warning(f"LLM parse failed, falling back to regex: {e}")

    # Regex fallback
    return regex_parse(query)


def _llm_parse(query: str) -> Optional[dict]:
    """Parse using Gemini."""
    response = gemini_request("gemini-3.1-flash-lite", "generateContent", {
        "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [{"parts": [{"text": query}]}],
        "generationConfig": {"responseMimeType": "application/json"},
    })
    raw = response["candidates"][0]["content"]["parts"][0]["text"].strip()

    # Strip markdown code fences if present
    if raw.startswith("```"):
        raw = re.sub(r"^```[a-z]*\n?", "", raw)
        raw = re.sub(r"\n?```$", "", raw)

    # Try to parse JSON
    try:
        parsed = json.loads(raw)
        budget = parsed.get("time_budget")
        if not isinstance(budget, (int, float)) or isinstance(budget, bool) or not 0.005 <= budget <= 1440:
            return None
        topic = parsed.get("topic")
        content_type = parsed.get("content_type")
        return {
            "time_budget": budget,
            "topic": topic if isinstance(topic, str) else None,
            "content_type": content_type if content_type in (
                "twitter_thread", "substack", "article", "pdf_report", "research_paper",
            ) else None,
        }
    except json.JSONDecodeError:
        logger.warning(f"LLM returned invalid JSON: {raw}")
        return None


def regex_parse(query: str) -> dict:
    """Regex-based fallback parser per PRD Section 12."""
    time_match = re.search(r"(\d+(?:\.\d+)?)\s*(minutes?|mins?|m|hours?|hrs?|h)\b", query, re.IGNORECASE)
    time_budget = None
    if time_match:
        time_budget = float(time_match[1])
        if time_match[2].lower().startswith("h"):
            time_budget *= 60

    # Extract content type
    content_type = None
    if re.search(r'thread|twitter|tweet', query, re.IGNORECASE):
        content_type = 'twitter_thread'
    elif re.search(r'substack', query, re.IGNORECASE):
        content_type = 'substack'
    elif re.search(r'pdf|paper|report', query, re.IGNORECASE):
        content_type = 'pdf_report'

    topic_match = re.search(r"\b(?:about|on)\s+(.+?)\s*[.!?]*$", query, re.IGNORECASE)
    return {
        "time_budget": time_budget,
        "topic": topic_match[1].strip() if topic_match else None,
        "content_type": content_type,
    }
