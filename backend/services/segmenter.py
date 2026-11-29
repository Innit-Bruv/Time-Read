"""Content segmenter — splits articles into timed reading segments.

Constraint: Never split mid-sentence. Always break on paragraph boundaries.
"""
from services.text_utils import DISPLAY_WPM, count_words

SEGMENT_MINUTES = 6


def segment_content(text: str, reading_speed: int = DISPLAY_WPM) -> list[dict]:
    """Split text into segments of roughly DISPLAY_WPM * SEGMENT_MINUTES words.

    Always breaks on paragraph boundaries (double newline).
    reading_speed parameter is kept for API compat but ignored — we always
    use DISPLAY_WPM (200) so stored estimated_time matches display time.

    Args:
        text: Clean text to segment.
        reading_speed: Ignored. Always uses DISPLAY_WPM (200).

    Returns:
        List of dicts with keys: text, word_count, estimated_time, segment_index
    """
    words_per_segment = DISPLAY_WPM * SEGMENT_MINUTES
    paragraphs = text.split("\n\n")
    segments = []
    current_chunk: list[str] = []
    current_words = 0

    for para in paragraphs:
        para = para.strip()
        if not para:
            continue

        para_words = count_words(para)

        if current_words + para_words > words_per_segment and current_chunk:
            # Close current segment
            segments.append(_build_segment(current_chunk, reading_speed, len(segments)))
            current_chunk = [para]
            current_words = para_words
        else:
            current_chunk.append(para)
            current_words += para_words

    # Don't forget the last chunk
    if current_chunk:
        segments.append(_build_segment(current_chunk, reading_speed, len(segments)))

    return segments


def _build_segment(paragraphs: list[str], _reading_speed: int, index: int) -> dict:
    """Build a segment dict from a list of paragraphs."""
    text = "\n\n".join(paragraphs)
    word_count = count_words(text)
    estimated_time = round(word_count / DISPLAY_WPM, 2)

    return {
        "text": text,
        "word_count": word_count,
        "estimated_time": estimated_time,
        "segment_index": index,
    }
