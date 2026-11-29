"use client";

import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import UrlIngestPanel from "@/components/UrlIngestPanel";
import { getArchive, type ArchiveItem } from "@/lib/api";
import { formatReadingTime } from "@/lib/utils";

export type DeskMode = "guided" | "brief" | "originals";

const presets = [5, 10, 15, 30];

const modes: { value: DeskMode; title: string; detail: string }[] = [
    { value: "guided", title: "Brief + read", detail: "Get the gist, then read the sources." },
    { value: "brief", title: "Brief only", detail: "Catch up across several reads." },
    { value: "originals", title: "Read originals", detail: "Spend the whole window reading." },
];

const formats = [
    { value: "", label: "All formats" },
    { value: "article", label: "Articles" },
    { value: "substack", label: "Substack" },
    { value: "twitter_thread", label: "X threads" },
    { value: "pdf_report", label: "PDFs" },
    { value: "research_paper", label: "Research papers" },
];

export function DeskHeader({ inLibrary = false }: { inLibrary?: boolean }) {
    return (
        <header className="desk-header">
            <Link href="/" className="desk-wordmark" aria-label="TimeRead home">Time<span>Read</span></Link>
            <nav aria-label="Main navigation">
                <Link href={inLibrary ? "/" : "/archive"}>
                    {inLibrary ? "Reading desk" : "Library"} <span aria-hidden="true">↗</span>
                </Link>
            </nav>
        </header>
    );
}

export default function ReadingDesk({ time, onTime, mode, onMode, topic, onTopic, format, onFormat,
    onStart, onRead, opening, error }: {
    time: number | null;
    onTime: (time: number | null) => void;
    mode: DeskMode;
    onMode: (mode: DeskMode) => void;
    topic: string;
    onTopic: (topic: string) => void;
    format: string;
    onFormat: (format: string) => void;
    onStart: () => void;
    onRead: (item: ArchiveItem) => void;
    opening: string | null;
    error: string;
}) {
    const [customTime, setCustomTime] = useState(time !== null && !presets.includes(time));
    const [customValue, setCustomValue] = useState(customTime ? String(time) : "");
    const { data: library, error: libraryError, isLoading, mutate } = useSWR(
        ["reading-desk-library"],
        () => getArchive({ limit: 4 }),
        { refreshInterval: (data) => data?.items.some((item) => ["pending", "processing"].includes(item.status)) ? 3500 : 0 },
    );
    const empty = library?.total === 0;
    const suggestedBrief = time ? Math.min(3, Math.max(1, time / 3)) : 0;
    const suggestedWidth = mode === "guided" && time ? suggestedBrief / time * 100 : mode === "brief" ? 100 : 0;

    return (
        <main className="reading-desk">
            <div className="desk-wrap">
                <DeskHeader />
                <div className="desk-intro">
                    <h1>Time to read.</h1>
                    <p>Choose a window and make progress through your saved reads.</p>
                </div>
                <div className="desk-grid">
                    <form className="desk-setup" onSubmit={(event) => { event.preventDefault(); if (time) onStart(); }}>
                        <fieldset>
                            <legend className="desk-label">How much time do you have?</legend>
                            <div className="desk-times">
                                {presets.map((minutes) => (
                                    <label key={minutes} className="desk-choice desk-time">
                                        <input type="radio" name="desk-minutes" value={minutes} checked={!customTime && time === minutes}
                                            onChange={() => { setCustomTime(false); onTime(minutes); }} />
                                        <span><strong>{minutes}</strong> <small>min</small></span>
                                    </label>
                                ))}
                                <button type="button" className="desk-custom" aria-expanded={customTime}
                                    onClick={() => {
                                        setCustomTime(!customTime);
                                        if (customTime) onTime(10);
                                        else onTime(Number(customValue) || null);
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
                                            onTime(Number.isInteger(minutes) && minutes >= 1 && minutes <= 120 ? minutes : null);
                                        }} />
                                </label>
                            )}
                        </fieldset>

                        <fieldset>
                            <legend className="desk-label">How do you want to read?</legend>
                            <div className="desk-modes">
                                {modes.map(({ value, title, detail }) => (
                                    <label key={value} className="desk-choice desk-mode">
                                        <input type="radio" name="desk-mode" value={value} checked={mode === value}
                                            onChange={() => onMode(value)} />
                                        <span><strong>{title}</strong><small>{detail}</small></span>
                                    </label>
                                ))}
                            </div>
                        </fieldset>

                        <details className="desk-preferences">
                            <summary>Focus on a topic or format</summary>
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
                        </details>

                        {time !== null && (
                            <div className="desk-target">
                                <div className="desk-track" aria-hidden="true">
                                    <span className="desk-track-brief" style={{ width: `${suggestedWidth}%` }} />
                                    <span className="desk-track-read" style={{ width: `${100 - suggestedWidth}%` }} />
                                </div>
                                <div className="desk-target-labels">
                                    {mode !== "originals" && <span>Briefing{mode === "guided" && " first"}</span>}
                                    {mode !== "brief" && <span>Original reads</span>}
                                </div>
                            </div>
                        )}
                        <button className="desk-primary" disabled={!time || empty}>
                            {empty ? "Save a read to start" : time ? `Start ${time}-minute session` : "Choose a time"} <span aria-hidden="true">→</span>
                        </button>
                        {mode !== "originals" && <p className="desk-disclosure">Briefings share selected passages with Gemini when it’s connected.</p>}
                    </form>

                    <aside className="desk-shelf" aria-labelledby="desk-shelf-title">
                        <div className="desk-shelf-heading">
                            <h2 id="desk-shelf-title">On your shelf</h2>
                            {library && <span>{library.total} {library.total === 1 ? "read" : "reads"}</span>}
                        </div>
                        {error && <p role="alert" className="desk-error">{error}</p>}
                        {libraryError ? (
                            <p role="alert" className="desk-shelf-note">Couldn’t load your shelf.{" "}
                                <button type="button" onClick={() => mutate()} className="desk-link">Retry</button>
                            </p>
                        ) : isLoading ? <p role="status" className="desk-shelf-note">Opening your shelf…</p>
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
                                    Save a read below or <Link className="desk-link" href="/demo">try a sample session</Link>.
                                </p>
                            )}
                        <Link href="/archive" className="desk-link desk-library-link">Browse library <span aria-hidden="true">→</span></Link>
                        <div className="desk-save"><UrlIngestPanel onSaved={() => { void mutate(); }} /></div>
                    </aside>
                </div>
            </div>
        </main>
    );
}
