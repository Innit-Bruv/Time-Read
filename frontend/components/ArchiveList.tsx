"use client";

import { useState } from "react";
import useSWR from "swr";
import { deleteContent, getArchive, ingestContent, markFinished, undeleteContent, type ArchiveItem } from "@/lib/api";
import { formatReadingTime } from "@/lib/utils";

const formats = [
    { value: "article", label: "Article" },
    { value: "substack", label: "Substack" },
    { value: "twitter_thread", label: "X thread" },
    { value: "pdf_report", label: "PDF" },
    { value: "research_paper", label: "Research paper" },
];
const pageSize = 20;

export default function ArchiveList({ refreshKey, onSelectItem, loadingContentId }: {
    refreshKey: number;
    onSelectItem: (item: ArchiveItem) => void;
    loadingContentId: string | null;
}) {
    const [searchInput, setSearchInput] = useState("");
    const [search, setSearch] = useState("");
    const [contentType, setContentType] = useState("");
    const [sort, setSort] = useState("recent");
    const [showFinished, setShowFinished] = useState(false);
    const [page, setPage] = useState(1);
    const [busyId, setBusyId] = useState("");
    const [undo, setUndo] = useState<ArchiveItem | null>(null);
    const [actionError, setActionError] = useState("");
    const { data, error, isLoading, mutate } = useSWR(
        ["archive", refreshKey, search, contentType, sort, showFinished, page],
        () => getArchive({ search, content_type: contentType, sort, hide_finished: !showFinished, page, limit: pageSize }),
        {
            refreshInterval: (data) => data?.items.some((item) => ["pending", "processing"].includes(item.status)) ? 3000 : 0,
        },
    );
    const lastPage = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize));

    async function run(item: ArchiveItem, action: () => Promise<void>, removesFromPage = false) {
        if (busyId) return;
        setBusyId(item.content_id);
        setActionError("");
        try {
            await action();
            if (removesFromPage && data?.items.length === 1 && page > 1) setPage(page - 1);
            else await mutate();
        } catch (error) {
            setActionError(error instanceof Error ? error.message : "Could not update your library.");
        } finally {
            setBusyId("");
        }
    }

    return (
        <section aria-labelledby="saved-reads" className="desk-archive space-y-5">
            <h2 id="saved-reads" className="font-serif text-3xl text-accent">Saved reads</h2>
            <form className="flex gap-2" onSubmit={(event) => {
                event.preventDefault();
                setSearch(searchInput.trim());
                setPage(1);
            }}>
                <input type="search" aria-label="Search saved reads" value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)} placeholder="Search the library"
                    className="min-w-0 flex-1 rounded-lg border border-accent/20 bg-transparent px-4 py-2 text-sm" />
                <button className="btn-ghost">Search</button>
            </form>
            <div className="flex flex-wrap items-center gap-4 text-sm">
                <label>
                    Format{" "}
                    <select className="desk-archive-select rounded px-2 py-1" value={contentType}
                        onChange={(event) => { setContentType(event.target.value); setPage(1); }}>
                        <option value="">All formats</option>
                        {formats.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </label>
                <label>
                    Sort{" "}
                    <select className="desk-archive-select rounded px-2 py-1" value={sort}
                        onChange={(event) => { setSort(event.target.value); setPage(1); }}>
                        <option value="recent">Newest first</option>
                        <option value="oldest">Oldest first</option>
                        <option value="unread">Unread first</option>
                    </select>
                </label>
                <label className="flex items-center gap-2">
                    <input type="checkbox" checked={showFinished} className="accent-[var(--accent)]"
                        onChange={(event) => { setShowFinished(event.target.checked); setPage(1); }} />
                    Include finished
                </label>
            </div>
            {actionError && <p role="alert" className="text-sm text-[#9b321c]">{actionError}</p>}
            {undo && (
                <p role="status" className="text-sm text-muted">
                    Removed {undo.title}.{" "}
                    <button className="text-accent underline" disabled={!!busyId} onClick={() => run(undo, async () => {
                        await undeleteContent(undo.content_id);
                        setUndo(null);
                    })}>Undo</button>
                </p>
            )}
            {error ? <p role="alert" className="text-sm text-[#9b321c]">{error.message} <button className="underline" onClick={() => mutate()}>Retry</button></p>
                : isLoading ? <p role="status" className="text-sm text-muted">Loading saved reads…</p>
                : !data?.items.length ? <p className="text-sm text-muted">{search ? "No reads match your search." : "No saved reads match these filters."}</p>
                : (
                    <ul className="space-y-3">
                        {data.items.map((item) => (
                            <li key={item.content_id} className="desk-archive-item flex flex-wrap items-center justify-between gap-4 p-4">
                                <div className="min-w-0 flex-1 basis-[230px]">
                                    <h3 className="break-words font-serif text-xl">{item.title}</h3>
                                    <p className="mt-1 text-sm text-muted">
                                        {[formats.find((format) => format.value === item.content_type)?.label, item.source,
                                            item.status === "ready" ? formatReadingTime(item.estimated_time) : "Preparing"].filter(Boolean).join(" · ")}
                                    </p>
                                    {item.status === "failed" && <p className="mt-1 text-sm text-[#9b321c]">{item.error_message || "Could not prepare this read."}</p>}
                                    {item.completion_percent > 0 && (
                                        <p className="mt-1 text-xs text-accent">{item.completion_percent >= 100 ? "Finished" : `${Math.floor(item.completion_percent)}% read`}</p>
                                    )}
                                </div>
                                <div className="flex flex-wrap items-center gap-4 text-sm">
                                    {item.status === "ready" && (
                                        <button className="text-accent underline" disabled={!!loadingContentId}
                                            onClick={() => onSelectItem(item)}>
                                            {loadingContentId === item.content_id ? "Opening…" : item.completion_percent >= 100
                                                ? "Read again" : item.completion_percent > 0 ? "Resume" : "Read"}
                                        </button>
                                    )}
                                    {item.status === "ready" && item.completion_percent < 100 && (
                                        <button className="text-muted hover:text-accent" disabled={!!busyId}
                                            onClick={() => run(item, async () => { await markFinished(item.content_id); }, !showFinished)}>Mark finished</button>
                                    )}
                                    {item.status === "failed" && item.url && (
                                        <button className="text-accent underline" disabled={!!busyId}
                                            onClick={() => run(item, async () => { await ingestContent({ url: item.url! }); })}>Retry</button>
                                    )}
                                    <button className="text-muted hover:text-[#9b321c]" disabled={!!busyId}
                                        aria-label={`Remove ${item.title}`} onClick={() => run(item, async () => {
                                            await deleteContent(item.content_id);
                                            setUndo(item);
                                        }, true)}>Remove</button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            {(page > 1 || lastPage > 1) && (
                <nav aria-label="Library pages" className="flex items-center justify-between gap-3 text-sm">
                    <button className="btn-ghost" disabled={page === 1 || isLoading} onClick={() => setPage(page - 1)}>Previous</button>
                    <span>Page {page}</span>
                    <button className="btn-ghost" disabled={page >= lastPage || isLoading} onClick={() => setPage(page + 1)}>Next</button>
                </nav>
            )}
        </section>
    );
}
