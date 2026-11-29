"use client";

import { useState } from "react";
import { getFeed, ingestContent, type FeedEntry } from "@/lib/api";

export default function RSSFeedInput({ onSaved }: { onSaved: () => void }) {
    const [url, setUrl] = useState("");
    const [feed, setFeed] = useState<{ entries: FeedEntry[]; feedTitle: string } | null>(null);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState<string[]>([]);
    const [error, setError] = useState("");

    async function preview() {
        setLoading(true);
        setError("");
        try {
            setFeed(await getFeed(url.trim()));
        } catch (error) {
            setFeed(null);
            setError(error instanceof Error ? error.message : "Could not load the feed.");
        } finally {
            setLoading(false);
        }
    }

    async function save(entries: FeedEntry[]) {
        setSaving(true);
        setError("");
        let failed = 0;
        for (const entry of entries) {
            try {
                await ingestContent({ url: entry.link, title: entry.title });
                setSaved((previous) => [...previous, entry.link]);
            } catch {
                failed++;
            }
        }
        if (failed) setError(`Could not save ${failed} ${failed === 1 ? "link" : "links"}. Try again.`);
        if (failed < entries.length) onSaved();
        setSaving(false);
    }

    return (
        <details className="desk-rss space-y-4 rounded border border-accent/15 p-4">
            <summary className="cursor-pointer font-medium text-accent">Import from an RSS feed</summary>
            <form className="flex flex-wrap gap-2" onSubmit={(event) => {
                event.preventDefault();
                void preview();
            }}>
                <input type="url" required aria-label="RSS feed URL" value={url} onChange={(event) => setUrl(event.target.value)}
                    placeholder="https://example.com/feed.xml"
                    className="min-w-0 flex-1 rounded-lg border border-accent/20 bg-transparent px-3 py-2 text-sm" />
                <button className="btn-ghost" disabled={!url.trim() || loading || saving}>{loading ? "Loading…" : "Preview feed"}</button>
            </form>
            {error && <p role="alert" className="text-sm text-[#9b321c]">{error}</p>}
            {feed && (
                <>
                    <div className="flex items-center justify-between gap-3 text-sm">
                        <strong>{feed.feedTitle || "Latest entries"}</strong>
                        <button className="text-accent underline" disabled={loading || saving || feed.entries.every((entry) => saved.includes(entry.link))}
                            onClick={() => save(feed.entries.filter((entry) => !saved.includes(entry.link)))}>Save all</button>
                    </div>
                    <ul className="max-h-72 space-y-2 overflow-auto">
                        {feed.entries.map((entry, index) => (
                            <li className="flex items-center justify-between gap-4 border-t border-accent/10 py-2 text-sm" key={`${entry.link}-${index}`}>
                                <a href={entry.link} target="_blank" rel="noreferrer" className="hover:underline">{entry.title}</a>
                                <button className="shrink-0 text-accent" disabled={saving || saved.includes(entry.link)} onClick={() => save([entry])}>
                                    {saved.includes(entry.link) ? "Added" : "Save"}
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </details>
    );
}
