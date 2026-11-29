"""Optional Gemini semantic ranking with 768-dimensional vectors."""
import os

import httpx

EMBEDDING_MODEL = "gemini-embedding-2"
EMBEDDING_DIMS = 768


def gemini_request(model: str, operation: str, body: dict, *, timeout: int = 5) -> dict:
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key:
        raise ValueError("GEMINI_API_KEY is not configured")
    response = httpx.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:{operation}",
        headers={"x-goog-api-key": key},
        json=body,
        timeout=timeout,
    )
    response.raise_for_status()
    return response.json()


def generate_embedding(text: str, *, search_query: bool = False) -> list[float]:
    prompt = f"task: search result | query: {text}" if search_query else f"title: none | text: {text}"
    result = gemini_request(EMBEDDING_MODEL, "embedContent", {
        "content": {"parts": [{"text": prompt}]},
        "outputDimensionality": EMBEDDING_DIMS,
    })
    embedding = result["embedding"]["values"]
    if len(embedding) != EMBEDDING_DIMS:
        raise ValueError("Unexpected embedding dimensions")
    return embedding
