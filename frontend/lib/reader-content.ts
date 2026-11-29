import type { RecommendItem, SegmentResponse } from "./api";

interface ReadingSection {
    item: RecommendItem;
    start: number;
    length: number;
    offset: number;
    paragraphCount: number;
}

export function groupReads(items: RecommendItem[]) {
    const groups: { items: RecommendItem[]; minutes: number; startsAt: number }[] = [];
    let elapsed = 0;
    for (const item of items) {
        let group = groups.at(-1);
        const last = group?.items.at(-1);
        if (!group || last?.content_id !== item.content_id || last.segment_index + 1 !== item.segment_index
            || last.paragraph_end != null || (item.paragraph_start ?? 0) > 0) {
            group = { items: [], minutes: 0, startsAt: elapsed };
            groups.push(group);
        }
        group.items.push(item);
        group.minutes += item.estimated_time;
        elapsed += item.estimated_time;
    }
    return { groups, totalTime: elapsed };
}

function splitForReading(text: string) {
    // Keep the paragraph indexes used by the backend even for compact Markdown.
    const blocks = text.split("\n\n").filter((block) => block.trim());
    if (blocks.length > 1) return { blocks, separator: "\n\n" };
    const lines = text.split("\n").filter((line) => line.trim());
    const structured = /^(?:[ \t]{2,}|[ \t]*(?:[#>|]|\x60{3}|~{3}|[-+*]\s|\d+[.)]\s))/m.test(text);
    return structured
        ? { blocks: lines, separator: "\n" }
        : { blocks: lines.map((line) => line.trim()), separator: "\n\n" };
}

export function buildReadingPage(
    items: RecommendItem[],
    segments: Record<string, SegmentResponse>,
    resumePositions?: Record<string, number>,
) {
    const sections: ReadingSection[] = [];
    const lineEnds: number[] = [];
    const wordsThrough = [0];
    const markdownParts = [];
    let line = 0;
    let words = 0;
    let resumeAt = 0;

    for (const item of items) {
        const segment = segments[item.segment_id];
        if (!segment) break;

        const { blocks, separator } = splitForReading(segment.text);
        const start = item.paragraph_start ?? 0;
        const visible = blocks.slice(start, item.paragraph_end ?? blocks.length);
        const offset = lineEnds.length;
        const saved = Math.max(0, Math.min(visible.length, (resumePositions?.[item.segment_id] ?? 0) - start));
        sections.push({ item, start, offset, length: visible.length, paragraphCount: blocks.length });
        if (resumeAt === offset) resumeAt += saved;

        if (!visible.length) continue;
        if (markdownParts.length) line += 1;
        markdownParts.push(visible.join(separator));
        for (const [index, block] of visible.entries()) {
            if (index) line += separator.length - 1;
            line += block.split("\n").length;
            lineEnds.push(line);
            const text = block.replace(/!\[([^\]]*)\]\([^)]*\)|\[([^\]]*)\]\([^)]*\)/g, "$1$2");
            words += text.match(/\S+/g)?.filter((token) => /[\p{L}\p{N}]/u.test(token)).length ?? 0;
            wordsThrough.push(words);
        }
    }

    return { sections, lineEnds, wordsThrough, markdown: markdownParts.join("\n\n"), resumeAt };
}
