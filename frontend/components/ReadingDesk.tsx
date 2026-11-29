"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import useSWR from "swr";
import UrlIngestPanel from "@/components/UrlIngestPanel";
import { getArchive, getReadingPicks, type ArchiveItem, type ReadingPick } from "@/lib/api";
import { formatReadingTime } from "@/lib/utils";

export type DeskMode = "brief" | "originals";

const presets = [5, 10, 15, 30];

const formats = [
    { value: "", label: "All formats" },
    { value: "article", label: "Articles" },
    { value: "substack", label: "Substack" },
    { value: "twitter_thread", label: "X threads" },
    { value: "pdf_report", label: "PDFs" },
    { value: "research_paper", label: "Research papers" },
];

export function DeskHeader({ inLibrary = false, hasCapture = false }: { inLibrary?: boolean; hasCapture?: boolean }) {
    return (
        <header className="desk-header">
            <Link href="/" className="desk-wordmark" aria-label="TimeRead home">Time<span>Read</span></Link>
            <nav aria-label="Main navigation">
                {hasCapture && <a href="#desk-capture">Save a link</a>}
                <Link href={inLibrary ? "/" : "/archive"}>
                    {inLibrary ? "Reading desk" : "Library"} <span aria-hidden="true">↗</span>
                </Link>
            </nav>
        </header>
    );
}

export function PickCard({ pick, onRead, rediscovered = false, sample = false }: {
    pick: ReadingPick;
    onRead: () => void;
    rediscovered?: boolean;
    sample?: boolean;
}) {
    const [imageFailed, setImageFailed] = useState(false);
    const first = pick.plan.items[0];
    let image: string | undefined;
    try {
        const url = new URL(pick.cover_image ?? "");
        if (url.protocol === "https:") image = url.href;
    } catch {
        // Older imports may only have a title and text.
    }
    return (
        <article className="desk-pick" aria-labelledby="desk-pick-title">
            <div className="desk-pick-copy">
                <p className="desk-pick-meta">
                    {sample ? "Sample read" : rediscovered ? "From deeper on your shelf" : pick.resume ? "Pick up where you left off" : "A pick from your shelf"}
                    <span aria-hidden="true"> · </span>
                    {formatReadingTime(pick.plan.total_estimated_time)}
                </p>
                <h2 id="desk-pick-title">{first.title}</h2>
                {(first.author || first.source) && (
                    <p className="desk-pick-byline">{[first.author, first.source].filter(Boolean).join(" · ")}</p>
                )}
                {pick.opening && <p className="desk-pick-preview">{pick.opening}</p>}
                <p className="desk-pick-scope">
                    {pick.next_heading ? <>Stop before <strong>{pick.next_heading}</strong></>
                        : pick.resume ? "Finish the rest of this read." : "Read the whole piece."}
                </p>
                <button type="button" className="desk-primary" onClick={onRead}>
                    {pick.resume ? "Resume reading" : "Read this"} <span aria-hidden="true">→</span>
                </button>
            </div>
            <div className="desk-pick-image">
                {/* eslint-disable-next-line @next/next/no-img-element -- Covers come from saved publishers. */}
                <img src={image && !imageFailed ? image : "/desk-bookplate.webp"} alt="" decoding="async"
                    referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
            </div>
        </article>
    );
}

export default function ReadingDesk({ time, onTime, topic, onTopic, format, onFormat, onStart, onPick, onRead, opening, error }: {
    time: number | null;
    onTime: (time: number | null) => void;
    topic: string;
    onTopic: (topic: string) => void;
    format: string;
    onFormat: (format: string) => void;
    onStart: (mode: DeskMode) => void;
    onPick: (pick: ReadingPick) => void;
    onRead: (item: Pick<ArchiveItem, "content_id">) => void;
    opening: string | null;
    error: string;
}) {
    const [customTime, setCustomTime] = useState(time !== null && !presets.includes(time));
    const [customValue, setCustomValue] = useState(customTime ? String(time) : "");
    const [alternative, setAlternative] = useState(0);
    const [rediscover, setRediscover] = useState(false);
    const [marginOpen, setMarginOpen] = useState(false);
    const { data: library, error: libraryError, isLoading: shelfLoading, mutate: refreshShelf } = useSWR(
        ["reading-desk-library"],
        () => getArchive({ limit: 4 }),
        { refreshInterval: (data) => data?.items.some((item) => ["pending", "processing"].includes(item.status)) ? 3500 : 0 },
    );
    const { data: suggestions, error: pickError, isValidating, mutate: refreshPicks } = useSWR(
        time ? ["reading-picks", time] : null,
        () => getReadingPicks(time!),
        { dedupingInterval: 0, revalidateOnFocus: false, shouldRetryOnError: false },
    );
    const pick = rediscover ? suggestions?.rediscovered : suggestions?.picks[alternative] ?? suggestions?.picks[0];
    const canRediscover = suggestions?.rediscovered
        && suggestions.rediscovered.plan.items[0].content_id !== pick?.plan.items[0].content_id;
    const quickFinish = suggestions?.quick_finish;

    function changeTime(minutes: number | null) {
        setAlternative(0);
        setRediscover(false);
        onTime(minutes);
    }

    function chooseDuration(minutes: number) {
        setCustomTime(!presets.includes(minutes));
        setCustomValue(String(minutes));
        changeTime(minutes);
    }

    useEffect(() => {
        function onKey(event: KeyboardEvent) {
            if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey
                || (event.target instanceof HTMLElement && (event.target.isContentEditable
                    || event.target.closest("input, textarea, select, button, a, summary")))) return;
            if (event.key === "?") setMarginOpen((open) => !open);
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, []);

    return (
        <main className="reading-desk">
            <div className="desk-wrap">
                <DeskHeader hasCapture />
                <div className="desk-intro desk-now-intro">
                    <h1>Time to read.</h1>
                </div>
                <div className="desk-grid desk-now-grid">
                    <section className="desk-now" aria-label="Find a read">
                        <fieldset>
                            <legend className="desk-label">How much time do you have?</legend>
                            <div className="desk-times">
                                {presets.map((minutes) => (
                                    <label key={minutes} className="desk-choice desk-time">
                                        <input type="radio" name="desk-minutes" value={minutes} checked={!customTime && time === minutes}
                                            onChange={() => chooseDuration(minutes)} />
                                        <span><strong>{minutes}</strong> <small>min</small></span>
                                    </label>
                                ))}
                                <button type="button" className="desk-custom" aria-expanded={customTime}
                                    onClick={() => {
                                        setCustomTime(!customTime);
                                        changeTime(customTime ? 10 : Number(customValue) || null);
                                    }}>
                                    Custom
                                </button>
                            </div>
                            {customTime && (
                                <label className="desk-field desk-custom-field">
                                    Minutes
                                    <input type="number" value={customValue} min={1} max={120} inputMode="numeric" autoFocus
                                        onChange={(event) => {
                                            setCustomValue(event.target.value);
                                            const minutes = event.target.valueAsNumber;
                                            changeTime(Number.isInteger(minutes) && minutes >= 1 && minutes <= 120 ? minutes : null);
                                        }} />
                                </label>
                            )}
                        </fieldset>
                        <div className="desk-pick-slot" aria-live="polite">
                            {error && <p role="alert" className="desk-error">{error}</p>}
                            {pickError ? (
                                <p role="alert" className="desk-shelf-note">
                                    Couldn’t load a pick. <button type="button" className="desk-link" onClick={() => refreshPicks()}>Try again</button>
                                </p>
                            ) : !time ? <p className="desk-shelf-note">Enter how many minutes you have.</p>
                                : isValidating || !suggestions ? <p className="desk-shelf-note">Finding a read that fits…</p>
                                    : pick ? (
                                        <PickCard key={pick.plan.session_id} pick={pick}
                                            rediscovered={rediscover} onRead={() => onPick(pick)} />
                                    ) : (
                                        <div className="desk-pick-empty">
                                            <h2>{suggestions.shortest_full_minutes ? "This window is a little short." : "Nothing unread on the shelf yet."}</h2>
                                            {suggestions.shortest_full_minutes && (
                                                <p>The shortest read to finish takes about {formatReadingTime(suggestions.shortest_full_minutes)}.</p>
                                            )}
                                            {suggestions.shortest_full_minutes && suggestions.shortest_full_minutes <= 120 && (
                                                <button className="desk-link" type="button"
                                                    onClick={() => chooseDuration(Math.ceil(suggestions.shortest_full_minutes!))}>
                                                    Try {Math.ceil(suggestions.shortest_full_minutes)} minutes
                                                </button>
                                            )}
                                        </div>
                                    )}
                        </div>
                        {pick && !isValidating && (
                            <div className="desk-pick-actions">
                                {!!suggestions && suggestions.picks.length > 1 && (
                                    <button type="button" className="desk-link" onClick={() => {
                                        setAlternative(rediscover ? 0 : (alternative + 1) % suggestions.picks.length);
                                        setRediscover(false);
                                    }}>Another pick</button>
                                )}
                                {canRediscover && (
                                    <button type="button" className="desk-link" onClick={() => setRediscover(true)}>
                                        <span aria-hidden="true">✧ </span> Rediscover an older save
                                    </button>
                                )}
                            </div>
                        )}
                        {quickFinish && !isValidating && quickFinish.plan.items[0].content_id !== pick?.plan.items[0].content_id && (
                            <button className="desk-quick-finish" type="button" onClick={() => onPick(quickFinish)}>
                                <span className="desk-quick-mark" aria-hidden="true" />
                                <span>
                                    <span className="desk-quick-meta">Almost done · {formatReadingTime(quickFinish.plan.total_estimated_time)} left</span>
                                    <strong>{quickFinish.plan.items[0].title}</strong>
                                </span>
                                <span aria-hidden="true">→</span>
                            </button>
                        )}
                        <details className="desk-preferences desk-other-reads">
                            <summary>More ways to read</summary>
                            <div className="desk-filter-grid">
                                <label className="desk-field">Topic
                                    <input value={topic} onChange={(event) => onTopic(event.target.value)}
                                        maxLength={200} placeholder="e.g. product design" />
                                </label>
                                <label className="desk-field">Format
                                    <select value={format} onChange={(event) => onFormat(event.target.value)}>
                                        {formats.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                                    </select>
                                </label>
                            </div>
                            <div className="desk-pick-actions">
                                <button type="button" className="desk-link" disabled={!time} onClick={() => onStart("originals")}>Build a reading pack</button>
                                <button type="button" className="desk-link" disabled={!time || !topic.trim()}
                                    onClick={() => onStart("brief")}>Brief me on this topic</button>
                            </div>
                            <p className="desk-disclosure">Briefings send selected passages to Gemini.</p>
                        </details>
                    </section>

                    <aside className="desk-shelf desk-now-shelf" aria-labelledby="desk-shelf-title">
                        <div id="desk-capture" tabIndex={-1}>
                            <UrlIngestPanel onSaved={() => { void refreshShelf(); void refreshPicks(); }}
                                onRead={(contentId) => onRead({ content_id: contentId })} />
                        </div>
                        <div className="desk-shelf-heading"><h2 id="desk-shelf-title">Recent saves</h2></div>
                        {libraryError ? (
                            <p role="alert" className="desk-shelf-note">Couldn’t load your shelf.{" "}
                                <button type="button" onClick={() => refreshShelf()} className="desk-link">Retry</button>
                            </p>
                        ) : shelfLoading ? <p role="status" className="desk-shelf-note">Opening your shelf…</p>
                            : library?.items.length ? (
                                <ul className="desk-shelf-reads">
                                    {library.items.map((item) => (
                                        <li key={item.content_id}>
                                            <button type="button" disabled={item.status !== "ready" || !!opening}
                                                onClick={() => onRead(item)}>
                                                <span className="desk-read-title">{item.title}</span>
                                                <span className="desk-read-meta">
                                                    {item.source && <span>{item.source}</span>}
                                                    <span>{opening === item.content_id ? "Opening…" : item.status === "ready"
                                                        ? item.completion_percent > 0 ? `${Math.floor(item.completion_percent)}% read · Resume`
                                                            : formatReadingTime(item.estimated_time)
                                                        : item.status === "failed" ? "Needs attention" : "Preparing…"}</span>
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="desk-shelf-note">
                                    Save something to get started or <Link className="desk-link" href="/demo">try a sample</Link>.
                                </p>
                            )}
                        <Link href="/archive" className="desk-link desk-library-link">Open library <span aria-hidden="true">→</span></Link>
                    </aside>
                </div>
                <footer className="desk-margins">
                    <button type="button" aria-label="A note in the margin" aria-expanded={marginOpen}
                        onClick={() => setMarginOpen(!marginOpen)}>✦</button>
                    {marginOpen && <p role="status">A bookmark is permission to put the book down.</p>}
                </footer>
            </div>
        </main>
    );
}
