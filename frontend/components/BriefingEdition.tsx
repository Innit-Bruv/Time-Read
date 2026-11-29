import type { BriefingPassage, BriefingResponse } from "@/lib/api";
import { formatReadingTime } from "@/lib/utils";

export default function BriefingEdition({ edition, topic, onRead, opening, sample }: {
    edition: BriefingResponse;
    topic?: string;
    onRead?: (passage: BriefingPassage) => void;
    opening?: string;
    sample?: boolean;
}) {
    const passages = new Map(edition.evidence.map((passage) => [passage.id, passage]));
    const sourceCount = new Set(edition.evidence.map((passage) => passage.content_id)).size;

    function readSource(passage: BriefingPassage) {
        if (!onRead) return null;
        return (
            <button type="button" disabled={!!opening} onClick={() => onRead(passage)}
                className="mt-2 text-left text-sm text-accent underline underline-offset-4 disabled:opacity-50">
                {opening === passage.content_id ? "Opening…" : "Read the full source"}
            </button>
        );
    }

    return (
        <article aria-labelledby="briefing-title">
            <header className="border-b border-accent/25 pb-6">
                <p className="mb-2 text-sm text-accent">{sample ? "Sample briefing" : edition.mode === "synthesis" ? "Gemini briefing" : "Original excerpts"}</p>
                <h1 id="briefing-title" className="break-words font-serif text-4xl tracking-tight sm:text-5xl">
                    {topic || "Your reading briefing"}
                </h1>
                <p className="mt-3 text-sm text-muted">
                    {formatReadingTime(edition.total_estimated_time)} read · {sourceCount} {sourceCount === 1 ? "source" : "sources"}
                </p>
            </header>
            <ol className="divide-y divide-accent/15">
                {edition.entries.map((entry, index) => {
                    const cited = entry.evidence_ids.flatMap((id) => {
                        const passage = passages.get(id);
                        return passage ? [passage] : [];
                    });
                    return (
                        <li key={`${entry.evidence_ids[0]}-${index}`} className="space-y-3 py-6">
                            {entry.kind === "connection" && <h2 className="text-sm font-semibold text-accent">Across sources</h2>}
                            {entry.kind === "tension" && <h2 className="text-sm font-semibold text-accent">Where sources differ</h2>}
                            {entry.kind === "excerpt" ? (
                                <blockquote className="border-l-2 border-accent/30 pl-4 font-serif text-xl leading-relaxed">
                                    {entry.text}
                                </blockquote>
                            ) : <p className="font-serif text-xl leading-relaxed">{entry.text}</p>}
                            {cited.map((passage) => entry.kind === "excerpt" ? (
                                <div key={passage.id} className="text-sm text-muted">
                                    <p>{passage.title}{passage.source && ` · ${passage.source}`}</p>
                                    {readSource(passage)}
                                </div>
                            ) : (
                                <details key={passage.id} className="rounded-lg border border-accent/15 px-3 py-2 text-sm">
                                    <summary className="cursor-pointer text-accent">{passage.title}</summary>
                                    <p className="mb-2 mt-3 text-xs text-muted">
                                        Saved passage · Part {passage.segment_index + 1}, paragraph {passage.paragraph_index + 1}
                                    </p>
                                    <blockquote className="border-l border-accent/35 pl-3 leading-relaxed">
                                        <EvidenceQuote text={passage.text} quote={entry.evidence_quotes?.[passage.id]} />
                                    </blockquote>
                                    {readSource(passage)}
                                </details>
                            ))}
                        </li>
                    );
                })}
            </ol>
        </article>
    );
}


function EvidenceQuote({ text, quote }: { text: string; quote?: string }) {
    const start = quote ? text.indexOf(quote) : -1;
    if (start < 0 || !quote) return text;
    return (
        <>
            {text.slice(0, start)}
            <mark className="rounded bg-accent/25 text-inherit">{quote}</mark>
            {text.slice(start + quote.length)}
        </>
    );
}
