"""Unit tests for services/extractor.py.

Tests cover:
- fetch_and_extract routing (article vs pdf)
- ExtractionError raised correctly on failures
- HTTP failures propagated as ExtractionError
- PDF tempfile cleanup (no leak even on exception)
"""
import sys
import os
from unittest.mock import patch, MagicMock, call

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from services.extractor import ExtractionError


class TestFetchAndExtract:
    def _mock_trafilatura(self, text="Sample article text. " * 50, title="Test Title", author="John Doe"):
        """Return patch targets for a successful trafilatura extraction."""
        import json
        meta = json.dumps({"title": title, "author": author})
        return {
            'trafilatura.extract': MagicMock(side_effect=[text, meta]),
        }

    def test_raises_extraction_error_on_http_failure(self):
        import httpx
        from services.extractor import fetch_and_extract
        with patch('services.extractor.fetch_public') as mock_get:
            mock_get.side_effect = ExtractionError("fetch_failed: connection refused")
            try:
                fetch_and_extract("https://example.com/article", "article")
                assert False, "Should have raised ExtractionError"
            except ExtractionError as e:
                assert "fetch_failed" in str(e)

    def test_raises_extraction_error_on_http_status_error(self):
        import httpx
        from services.extractor import fetch_and_extract
        with patch('services.extractor.fetch_public') as mock_get:
            mock_response = MagicMock()
            mock_get.side_effect = ExtractionError("fetch_failed: 404 Not Found")
            try:
                fetch_and_extract("https://example.com/article", "article")
                assert False, "Should have raised ExtractionError"
            except ExtractionError:
                pass

    def test_routes_pdf_to_pdf_extractor(self):
        from services.extractor import fetch_and_extract
        with patch('services.extractor._extract_pdf') as mock_pdf:
            mock_pdf.return_value = {
                "clean_text": "word " * 200,
                "title": "",
                "author": "",
                "source": "example.com",
                "word_count": 200,
            }
            result = fetch_and_extract("https://example.com/doc.pdf", "pdf_report")
        mock_pdf.assert_called_once_with("https://example.com/doc.pdf")
        assert result["word_count"] == 200

    def test_trafilatura_success_returns_clean_text(self):
        import httpx
        from services.extractor import fetch_and_extract

        mock_response = MagicMock()
        mock_response.raise_for_status = MagicMock()
        mock_response.text = "<html><body>content</body></html>"

        long_text = "This is meaningful text content for a test. " * 15  # >100 words

        with patch('services.extractor.fetch_public', return_value=mock_response), \
             patch('trafilatura.extract', return_value=long_text):
            result = fetch_and_extract("https://example.com/article", "article")

        assert result["clean_text"] == long_text
        assert result["word_count"] > 0
        assert "source" in result

    def test_falls_back_to_newspaper_when_trafilatura_returns_none(self):
        import httpx
        from services.extractor import fetch_and_extract

        mock_response = MagicMock()
        mock_response.raise_for_status = MagicMock()
        mock_response.text = "<html>content</html>"

        long_text = "word " * 150

        mock_article = MagicMock()
        mock_article.text = long_text
        mock_article.title = "Newspaper Title"
        mock_article.authors = ["Jane Doe"]

        with patch('services.extractor.fetch_public', return_value=mock_response), \
             patch('trafilatura.extract', return_value=None), \
             patch('newspaper.Article', return_value=mock_article):
            result = fetch_and_extract("https://example.com/article", "article")

        assert result["clean_text"] == long_text
        assert result["title"] == "Newspaper Title"

    def test_raises_when_both_extractors_fail(self):
        import httpx
        from services.extractor import fetch_and_extract

        mock_response = MagicMock()
        mock_response.raise_for_status = MagicMock()
        mock_response.text = "<html></html>"
        mock_response.json.side_effect = ValueError("not JSON")

        with patch('services.extractor.fetch_public', return_value=mock_response), \
             patch('trafilatura.extract', return_value=None), \
             patch('services.extractor._extract_newspaper', return_value=None):
            try:
                fetch_and_extract("https://example.com/article", "article")
                assert False, "Should have raised ExtractionError"
            except ExtractionError as e:
                assert "extraction_failed" in str(e)


class TestExtractTwitter:
    def test_x_article_uses_content_blocks_when_post_text_is_empty(self):
        from services.extractor import fetch_and_extract

        cover = "https://pbs.twimg.com/media/cover.jpg"
        image = "https://pbs.twimg.com/media/chart.jpg"
        article = {
            "title": "A long-form article",
            "created_at": "2026-04-07T18:13:15.000Z",
            "cover_media": {"media_info": {"original_img_url": cover}},
            "media_entities": [{"media_id": "5", "media_info": {"original_img_url": image}}],
            "content": {
                "blocks": [
                    {"type": "header-two", "text": "The method"},
                    {"type": "unstyled", "text": "This is the real body of the article."},
                    {"type": "atomic", "text": " ", "entityRanges": [{"key": 0}]},
                ],
                "entityMap": [
                    {"key": "0", "value": {"type": "MEDIA", "data": {"mediaItems": [{"mediaId": "5"}]}}},
                ],
            },
        }
        response = MagicMock()
        response.json.return_value = {
            "status": {"id": "123", "text": "", "author": {"name": "An author"}, "article": article},
            "thread": [],
        }
        with patch("services.extractor.fetch_public", return_value=response) as fetch:
            result = fetch_and_extract("https://x.com/author/status/123", "twitter_thread")
        fetch.assert_called_once_with("https://api.fxtwitter.com/2/thread/123")
        assert result["title"] == article["title"]
        assert result["author"] == "An author"
        assert result["cover_image"] == cover
        assert result["clean_text"] == f"## The method\n\nThis is the real body of the article.\n\n![Article image]({image})"

    def test_x_error_page_is_rejected_even_if_it_has_enough_words(self):
        import httpx
        import pytest
        from services.extractor import ExtractionError, fetch_and_extract

        shell = ("We've detected that JavaScript is disabled in this browser. Please enable JavaScript "
                 "or switch to a supported browser to continue using x.com. ") * 6
        with patch("services.extractor.fetch_public", side_effect=[
            httpx.Response(200, json={"status": None}),
            httpx.Response(200, text=shell),
        ]), pytest.raises(ExtractionError, match="X returned an error page"):
            fetch_and_extract("https://x.com/author/status/123", "twitter_thread")

    def test_rewrites_x_com_to_fxtwitter(self):
        """Twitter URLs must be rewritten to fxtwitter.com before fetching."""
        import httpx
        from services.extractor import fetch_and_extract

        mock_response = MagicMock()
        mock_response.raise_for_status = MagicMock()
        mock_response.text = "<html><body>thread content</body></html>"

        long_text = "This is a Twitter thread about testing. " * 10

        captured_urls = []

        def fake_get(url, **kwargs):
            captured_urls.append(url)
            if "api.fxtwitter.com" in url:
                from services.extractor import ExtractionError
                raise ExtractionError("unavailable")
            return mock_response

        with patch('services.extractor.fetch_public', side_effect=fake_get), \
             patch('trafilatura.extract', return_value=long_text):
            try:
                fetch_and_extract("https://x.com/user/status/123456789", "twitter_thread")
            except Exception:
                pass

        assert captured_urls == [
            "https://api.fxtwitter.com/2/thread/123456789",
            "https://fxtwitter.com/user/status/123456789",
        ]

    def test_rewrites_twitter_com_to_fxtwitter(self):
        """twitter.com URLs are also rewritten to fxtwitter.com."""
        import httpx
        from services.extractor import fetch_and_extract

        mock_response = MagicMock()
        mock_response.raise_for_status = MagicMock()
        mock_response.text = "<html><body>thread</body></html>"
        mock_response.json.side_effect = ValueError("not JSON")

        long_text = "A Twitter thread. " * 15
        captured_urls = []

        def fake_get(url, **kwargs):
            captured_urls.append(url)
            if "api.fxtwitter.com" in url:
                from services.extractor import ExtractionError
                raise ExtractionError("unavailable")
            return mock_response

        with patch('services.extractor.fetch_public', side_effect=fake_get), \
             patch('trafilatura.extract', return_value=long_text):
            try:
                fetch_and_extract("https://twitter.com/user/status/123", "twitter_thread")
            except Exception:
                pass

        assert any("fxtwitter.com" in u for u in captured_urls)

    def test_twitter_source_is_original_domain(self):
        """Source field should reflect x.com, not fxtwitter.com."""
        from services.extractor import fetch_and_extract

        mock_response = MagicMock()
        mock_response.raise_for_status = MagicMock()
        mock_response.text = "<html><body>thread</body></html>"
        mock_response.json.side_effect = ValueError("not JSON")

        long_text = "Thread content here. " * 10

        with patch('services.extractor.fetch_public', return_value=mock_response), \
             patch('trafilatura.extract', return_value=long_text):
            result = fetch_and_extract("https://x.com/user/status/123", "twitter_thread")

        assert result["source"] == "x.com"

    def test_structured_thread_contains_only_the_author_in_post_order(self):
        import httpx
        from services.extractor import fetch_and_extract

        author = {"id": "owner", "name": "Thread Author"}
        focal = {"id": "2", "author": author, "text": "Second post"}
        payload = {
            "status": focal,
            "thread": [focal, {"id": "3", "author": {"id": "other"}, "text": "Reply"},
                       {"id": "1", "author": author, "text": "First post"}],
        }
        with patch("services.extractor.fetch_public", return_value=httpx.Response(200, json=payload)) as fetch:
            result = fetch_and_extract("https://x.com/owner/status/2", "twitter_thread")
        fetch.assert_called_once_with("https://api.fxtwitter.com/2/thread/2")
        assert result["clean_text"] == "First post\n\nSecond post"
        assert result["author"] == "Thread Author"
        assert result["word_count"] == 4

    def test_twitter_raises_extraction_error_on_empty_content(self):
        """ExtractionError raised when fxtwitter returns no usable content."""
        from services.extractor import fetch_and_extract, ExtractionError

        mock_response = MagicMock()
        mock_response.raise_for_status = MagicMock()
        mock_response.text = "<html></html>"
        mock_response.json.side_effect = ValueError("not JSON")

        with patch('services.extractor.fetch_public', return_value=mock_response), \
             patch('trafilatura.extract', return_value=None), \
             patch('services.extractor._extract_newspaper', return_value=None):
            try:
                fetch_and_extract("https://x.com/user/status/123", "twitter_thread")
                assert False, "Should have raised ExtractionError"
            except ExtractionError as e:
                assert "extraction_failed" in str(e)


class TestExtractPdfTempfileCleanup:
    def test_raises_extraction_error_on_pdf_too_large(self):
        import httpx
        from services.extractor import _extract_pdf, ExtractionError

        mock_response = MagicMock()
        mock_response.raise_for_status = MagicMock()
        # 21MB — exceeds 20MB limit
        mock_response.content = b"x" * (21 * 1024 * 1024)

        with patch('services.extractor.fetch_public', return_value=mock_response):
            try:
                _extract_pdf("https://example.com/huge.pdf")
                assert False, "Should have raised ExtractionError"
            except ExtractionError as e:
                assert "pdf_too_large" in str(e)

    def test_raises_extraction_error_on_too_little_text(self):
        import httpx
        from services.extractor import _extract_pdf, ExtractionError

        mock_response = MagicMock()
        mock_response.raise_for_status = MagicMock()
        mock_response.content = b"%PDF tiny"

        mock_pdf = MagicMock()
        mock_pdf.__enter__ = MagicMock(return_value=mock_pdf)
        mock_pdf.__exit__ = MagicMock(return_value=False)
        mock_page = MagicMock()
        mock_page.extract_text.return_value = "just a few words"  # < 100 words
        mock_pdf.pages = [mock_page]

        with patch('services.extractor.fetch_public', return_value=mock_response), \
             patch('pdfplumber.open', return_value=mock_pdf):
            try:
                _extract_pdf("https://example.com/tiny.pdf")
                assert False, "Should have raised ExtractionError"
            except ExtractionError as e:
                assert "extraction_failed" in str(e)


class TestCoverImageAndPublishDate:
    """Tests for cover_image and publish_date extraction in _extract_trafilatura."""

    def _run_trafilatura(self, meta_dict: dict, text: str = None):
        """Helper to run _extract_trafilatura with mocked trafilatura output."""
        import json
        from services.extractor import _extract_trafilatura

        html = "<html><body>content</body></html>"
        url = "https://example.com/article"
        long_text = text or ("word " * 150)
        meta_json = json.dumps(meta_dict)

        with patch('trafilatura.extract', side_effect=[long_text, meta_json]):
            return _extract_trafilatura(html, url)

    def test_cover_image_extracted_from_meta(self):
        """cover_image is populated when trafilatura returns an 'image' field."""
        result = self._run_trafilatura({"image": "https://example.com/og.jpg", "title": "T", "author": "A"})
        assert result is not None
        assert result["cover_image"] == "https://example.com/og.jpg"

    def test_cover_image_none_when_missing(self):
        """cover_image is None when trafilatura returns no 'image' field."""
        result = self._run_trafilatura({"title": "T", "author": "A"})
        assert result is not None
        assert result["cover_image"] is None

    def test_reader_retains_publisher_link(self):
        body = "See the [original study](https://example.com/study) for more."
        result = self._run_trafilatura({"title": "T"}, text=body)
        assert result["clean_text"] == body
        assert result["word_count"] == 6

    def test_publish_date_parsed_to_utc_datetime(self):
        """publish_date is a timezone-aware UTC datetime when a valid date is present."""
        from datetime import timezone as tz
        result = self._run_trafilatura({"date": "2024-03-15", "title": "T"})
        assert result is not None
        assert result["publish_date"] is not None
        assert result["publish_date"].tzinfo is not None
        assert result["publish_date"].year == 2024
        assert result["publish_date"].month == 3
        assert result["publish_date"].day == 15

    def test_malformed_date_does_not_crash(self):
        """Malformed publish_date values are silently ignored (publish_date = None)."""
        result = self._run_trafilatura({"date": "not-a-date", "title": "T"})
        assert result is not None
        assert result["publish_date"] is None
