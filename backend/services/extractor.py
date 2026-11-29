"""Content extractor — converts URLs to clean readable text.

Priority: trafilatura → newspaper3k → fallback
"""
import ipaddress
import logging
import re
import socket
from io import BytesIO
from time import monotonic
from urllib.parse import urlsplit
from datetime import datetime, timezone
from typing import Optional
import trafilatura
import httpx

from services.text_utils import count_words

logger = logging.getLogger(__name__)


PDF_LIMIT = 20 * 1024 * 1024


class ExtractionError(Exception):
    """Content could not be fetched or extracted."""


def is_x_error_page(text: str) -> bool:
    text = " ".join(text.casefold().replace("’", "'").split())
    return ("javascript is disabled" in text and "supported browser" in text
            or "something went wrong, but don't fret" in text)


def fetch_public(url: str, *, limit: int = PDF_LIMIT) -> httpx.Response:
    """Stream a bounded public response, checking every redirect before connecting."""
    try:
        target = httpx.URL(url)
        deadline = monotonic() + 25
        for _ in range(6):
            if target.scheme not in {"http", "https"} or not target.host or target.userinfo:
                raise ExtractionError("Only public HTTP and HTTPS URLs are supported")
            host = target.raw_host.decode("ascii")
            port = target.port or (443 if target.scheme == "https" else 80)
            if port not in {80, 443}:
                raise ExtractionError("Only standard web ports are supported")
            addresses = list(dict.fromkeys(
                entry[4][0] for entry in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
            ))
            if not addresses or any(
                not (ip := ipaddress.ip_address(address)).is_global or ip.is_multicast
                for address in addresses
            ):
                raise ExtractionError("Only public web addresses are supported")

            # Connect to a validated address while verifying HTTPS against the original hostname.
            headers = {"Host": target.netloc.decode("ascii"), "User-Agent": "Mozilla/5.0 (compatible; TimeRead/1.0)"}
            for address in addresses:
                try:
                    remaining = deadline - monotonic()
                    if remaining <= 0:
                        raise ExtractionError("fetch_failed: source took too long to respond")
                    with httpx.Client(trust_env=False, timeout=min(8, remaining)) as client:
                        with client.stream("GET", target.copy_with(host=address), headers=headers,
                                           extensions={"sni_hostname": host}) as response:
                            if response.has_redirect_location:
                                target = target.join(response.headers["location"])
                                break
                            response.raise_for_status()
                            body = bytearray()
                            for block in response.iter_bytes():
                                if monotonic() >= deadline:
                                    raise ExtractionError("fetch_failed: source took too long to respond")
                                body.extend(block)
                                if len(body) > limit:
                                    raise ExtractionError("download_too_large: document exceeds the download limit")
                            return httpx.Response(
                                response.status_code,
                                headers={"Content-Type": response.headers.get("content-type", "")},
                                content=bytes(body),
                                request=httpx.Request("GET", target),
                            )
                except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
                    last_error = exc
            else:
                raise last_error
        raise ExtractionError("fetch_failed: too many redirects")
    except (httpx.HTTPError, httpx.InvalidURL, OSError, ValueError) as exc:
        raise ExtractionError("fetch_failed: could not load the source URL") from exc


def fetch_and_extract(url: str, content_type: str) -> dict:
    """Fetch URL and extract clean text, title, author.
    
    Returns:
        dict with keys: clean_text, title, author, source, word_count
    
    Raises:
        ExtractionError if extraction fails or yields < 100 words.
    """
    if content_type == "pdf_report":
        return _extract_pdf(url)

    if content_type == "twitter_thread":
        return _extract_twitter(url)

    response = fetch_public(url)
    html = response.text
    source_url = str(response.url) if isinstance(response.url, httpx.URL) else url
    if "application/pdf" in response.headers.get("content-type", ""):
        return extract_pdf_bytes(response.content, source=urlsplit(url).hostname)

    x_page = urlsplit(source_url).hostname in {"x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"}
    if x_page and is_x_error_page(html):
        raise ExtractionError("extraction_failed: X returned an error page instead of the post")

    # Try trafilatura first (best for most articles)
    result = _extract_trafilatura(html, source_url)
    if result and len(result.get("clean_text", "").split()) >= 100 and not (x_page and is_x_error_page(result["clean_text"])):
        return result

    # Fallback: newspaper3k
    result = _extract_newspaper(html, source_url)
    if result and len(result.get("clean_text", "").split()) >= 100 and not (x_page and is_x_error_page(result["clean_text"])):
        return result

    raise ExtractionError("extraction_failed: could not extract sufficient content")


def _extract_trafilatura(html: str, url: str) -> Optional[dict]:
    """Extract using trafilatura."""
    try:
        text = trafilatura.extract(
            html,
            url=url,
            include_comments=False,
            include_tables=True,
            favor_recall=True,
            output_format="markdown",
            include_images=True,
            include_links=True,
        )
        if not text:
            return None

        metadata = trafilatura.extract(
            html, url=url, output_format="json", with_metadata=True,
            include_comments=False,
        )
        # trafilatura metadata extraction
        meta = {}
        if metadata:
            import json
            try:
                meta = json.loads(metadata) if isinstance(metadata, str) else {}
            except (json.JSONDecodeError, TypeError):
                meta = {}

        word_count = count_words(text)
        source = url.split("//")[-1].split("/")[0]  # extract domain

        # Cover image — trafilatura normalizes og:image/twitter:image/json-ld into "image"
        cover_image = meta.get("image") or None

        # Publish date — parse ISO string to UTC datetime; ignore malformed values
        publish_date = None
        date_str = meta.get("date") or None
        if date_str:
            try:
                publish_date = datetime.fromisoformat(date_str)
                if publish_date.tzinfo is None:
                    publish_date = publish_date.replace(tzinfo=timezone.utc)
            except (ValueError, TypeError):
                logger.debug(f"Could not parse publish_date '{date_str}' for {url}")

        return {
            "clean_text": text,
            "title": meta.get("title", ""),
            "author": meta.get("author", ""),
            "source": source,
            "word_count": word_count,
            "cover_image": cover_image,
            "publish_date": publish_date,
        }
    except Exception as e:
        logger.warning(f"trafilatura failed for {url}: {e}")
        return None


def _extract_newspaper(html: str, url: str) -> Optional[dict]:
    """Extract using newspaper3k as fallback."""
    try:
        from newspaper import Article
        article = Article(url)
        article.download(input_html=html)
        article.parse()

        if not article.text:
            return None

        words = article.text.split()
        source = url.split("//")[-1].split("/")[0]

        return {
            "clean_text": article.text,
            "title": article.title or "",
            "author": ", ".join(article.authors) if article.authors else "",
            "source": source,
            "word_count": len(words),
        }
    except Exception as e:
        logger.warning(f"newspaper3k failed for {url}: {e}")
        return None


def _x_image(media: dict) -> str | None:
    url = (media.get("media_info") or {}).get("original_img_url")
    if isinstance(url, str) and urlsplit(url).scheme == "https" and urlsplit(url).hostname == "pbs.twimg.com":
        return url
    return None


def _extract_x_article(article: dict, author: str | None, source: str | None) -> dict:
    content = article.get("content") or {}
    entities = {str(entry.get("key")): entry.get("value") or {} for entry in content.get("entityMap") or []}
    images = {str(entry.get("media_id")): _x_image(entry) for entry in article.get("media_entities") or []}
    prefixes = {"header-one": "# ", "header-two": "## ", "header-three": "### ",
                "blockquote": "> ", "ordered-list-item": "1. ", "unordered-list-item": "- "}
    blocks = []
    has_text = False
    for block in content.get("blocks") or []:
        kind = block.get("type")
        if kind != "atomic":
            text = (block.get("text") or "").strip()
            if text:
                blocks.append(prefixes.get(kind, "") + text)
                has_text = True
            continue

        for entity_range in block.get("entityRanges") or []:
            entity = entities.get(str(entity_range.get("key")), {})
            data = entity.get("data") or {}
            if entity.get("type") == "MEDIA":
                for item in data.get("mediaItems") or []:
                    if image := images.get(str(item.get("mediaId"))):
                        blocks.append(f"![Article image]({image})")
            if entity.get("type") == "TWEET" and str(data.get("tweetId", "")).isdigit():
                blocks.append(f"[Referenced post on X](https://x.com/i/status/{data['tweetId']})")

    text = "\n\n".join(blocks)
    words = count_words(text)
    if not has_text or not words or is_x_error_page(text):
        raise ExtractionError("extraction_failed: X did not provide the article text")
    try:
        published = datetime.fromisoformat(article.get("created_at") or "")
    except (ValueError, TypeError):
        published = None
    return {
        "clean_text": text,
        "title": article.get("title") or "Article on X",
        "author": author,
        "source": source,
        "word_count": words,
        "cover_image": _x_image(article.get("cover_media") or {}),
        "publish_date": published,
    }


def _extract_twitter(url: str) -> dict:
    """Read the author's available posts in a public X thread."""
    parsed = urlsplit(url)
    mirror_url = re.sub(r"^https?://(?:(?:www|mobile)\.)?(twitter\.com|x\.com)/",
                        "https://fxtwitter.com/", url, flags=re.IGNORECASE)
    post_id = re.search(r"/status/(\d+)(?:/|$)", parsed.path)
    if post_id and mirror_url != url:
        try:
            payload = fetch_public(f"https://api.fxtwitter.com/2/thread/{post_id[1]}").json()
            focal = payload.get("status") or {}
            author = focal.get("author") or {}
            name = author.get("name") or author.get("screen_name")
            if isinstance(focal.get("article"), dict):
                return _extract_x_article(focal["article"], name, parsed.hostname)
            author_id = author.get("id")
            posts = {focal.get("id"): focal}
            for post in payload.get("thread") or []:
                if author_id and (post.get("author") or {}).get("id") == author_id:
                    posts[post.get("id")] = post
            parts = [
                post["text"].strip() for _, post in sorted(posts.items(), key=lambda entry: int(entry[0] or 0))
                if post.get("text", "").strip()
            ]
            text = "\n\n".join(parts)
            if count_words(text) and not is_x_error_page(text):
                return {
                    "clean_text": text,
                    "source": parsed.hostname,
                    "title": f"{name} on X" if name else "Post on X",
                    "author": name,
                    "word_count": count_words(text),
                }
        except (ExtractionError, ValueError, TypeError, AttributeError):
            logger.debug("Structured X extraction unavailable", exc_info=True)

    html = fetch_public(mirror_url).text
    if is_x_error_page(html):
        raise ExtractionError("extraction_failed: X returned an error page instead of the post")
    for extract in (_extract_trafilatura, _extract_newspaper):
        result = extract(html, mirror_url)
        if result and count_words(result["clean_text"]) >= 30 and not is_x_error_page(result["clean_text"]):
            result["source"] = parsed.hostname
            return result
    raise ExtractionError("extraction_failed: could not extract readable X content")


def extract_pdf_bytes(data: bytes, source: str | None = "uploaded") -> dict:
    """Extract selectable text from a bounded PDF."""
    import pdfplumber

    if len(data) > PDF_LIMIT:
        raise ExtractionError("pdf_too_large: PDF exceeds 20MB limit")
    try:
        with pdfplumber.open(BytesIO(data)) as pdf:
            text = "\n\n".join(value for page in pdf.pages if (value := page.extract_text()))
    except Exception as exc:
        raise ExtractionError("pdf_read_failed: could not open this PDF") from exc
    words = text.split()
    if len(words) < 100:
        raise ExtractionError("extraction_failed: PDF has too little selectable text")
    return {"clean_text": text, "title": "", "author": "", "source": source, "word_count": len(words)}


def _extract_pdf(url: str) -> dict:
    try:
        response = fetch_public(url)
    except ExtractionError as exc:
        if str(exc).startswith("download_too_large"):
            raise ExtractionError("pdf_too_large: PDF exceeds 20MB limit") from exc
        raise
    return extract_pdf_bytes(response.content, source=urlsplit(url).hostname)
