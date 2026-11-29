"use client";

import { useState } from "react";
import useSWR from "swr";
import BriefingEdition from "@/components/BriefingEdition";
import Reader from "@/components/Reader";
import { getArticleReadingPlan, getBriefing, type BriefingRequest, type RecommendResponse } from "@/lib/api";

export default function BriefingView({ batch, request, onBack }: {
    batch: number;
    request: BriefingRequest;
    onBack: () => void;
}) {
    const [excluded, setExcluded] = useState<string[]>([]);
    const [excerptSources, setExcerptSources] = useState<string[]>([]);
    const [reader, setReader] = useState<RecommendResponse | null>(null);
    const [opening, setOpening] = useState("");
    const [sourceError, setSourceError] = useState("");
    const { data: edition, error, isValidating, mutate } = useSWR(
        ["briefing", batch, excluded],
        () => getBriefing({ ...request, synthesize: true, exclude_content_ids: excluded }),
        {
            shouldRetryOnError: false,
            revalidateOnFocus: false,
            revalidateOnReconnect: false,
            keepPreviousData: true,
        },
    );

    async function readSource(contentId: string) {
        if (opening) return;
        setOpening(contentId);
        setSourceError("");
        try {
            const pack = await getArticleReadingPlan(contentId);
            setReader(pack);
        } catch (error) {
            setSourceError(error instanceof Error ? error.message : "Could not open this source.");
        } finally {
            setOpening("");
        }
    }

    if (reader) {
        return <Reader key={reader.session_id} items={reader.items} resumePositions={reader.resume_positions}
            onEndSession={() => setReader(null)} />;
    }

    const currentSources = edition?.evidence.map((passage) => passage.content_id) ?? [];
    const nextExclusions = [...new Set([...excluded, ...excerptSources, ...currentSources])];

    return (
        <div className="space-y-6">
            <button type="button" className="desk-link text-sm" onClick={onBack}>← Reading desk</button>
            {isValidating && <p role="status" className="text-sm text-muted">Finding and checking the evidence for your briefing…</p>}
            {error && (
                <div role="alert" className="space-y-2 desk-error">
                    <p>{error.message}</p>
                    <button type="button" className="desk-link" onClick={() => mutate()} disabled={isValidating}>Try again</button>
                </div>
            )}
            {sourceError && <p role="alert" className="desk-error">{sourceError}</p>}
            {edition && (
                <div className="mx-auto max-w-[720px]">
                    <BriefingEdition edition={edition} topic={request.topic}
                        onRead={(passage) => readSource(passage.content_id)} opening={opening} />
                    {edition.synthesis_available && !error && edition.mode === "excerpts" && (
                        <div className="mb-4 rounded border border-accent/25 p-4">
                            <p role="status" className="mb-3 text-sm text-muted">This edition uses original passages. Gemini couldn’t complete a supported synthesis.</p>
                            <button type="button" className="desk-link text-sm" disabled={isValidating || !!opening}
                                onClick={() => { setExcerptSources(currentSources); void mutate(); }}>
                                Retry Gemini
                            </button>
                        </div>
                    )}
                    {!error && nextExclusions.length <= 60 && (
                        <button type="button" className="desk-primary" disabled={isValidating || !!opening}
                            onClick={() => {
                                setSourceError("");
                                setExcerptSources([]);
                                setExcluded(nextExclusions);
                            }}>
                            Brief me on other reads <span aria-hidden="true">→</span>
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
