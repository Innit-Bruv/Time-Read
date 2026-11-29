"use client";

import Link from "next/link";
import { useState } from "react";
import AutoPackView from "@/components/AutoPackView";
import BriefingView from "@/components/BriefingView";
import Reader from "@/components/Reader";
import ReadingDesk, { DeskHeader, type DeskMode } from "@/components/ReadingDesk";
import ReadingPack from "@/components/ReadingPack";
import { createManualSession, getArticleReadingPlan, getRecommendations, type ArchiveItem, type RecommendResponse } from "@/lib/api";
import "./reading-desk.css";

type View = "home" | "suggested" | "customize" | "reading" | "briefing";

export default function Home() {
    const [view, setView] = useState<View>("home");
    const [time, setTime] = useState<number | null>(10);
    const [mode, setMode] = useState<DeskMode>("guided");
    const [topic, setTopic] = useState("");
    const [type, setType] = useState("");
    const [briefingBatch, setBriefingBatch] = useState(0);
    const [loading, setLoading] = useState(false);
    const [opening, setOpening] = useState<string | null>(null);
    const [error, setError] = useState("");
    const [pack, setPack] = useState<RecommendResponse | null>(null);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);

    function returnToDesk() {
        setError("");
        setView("home");
        window.scrollTo(0, 0);
    }

    function startSession() {
        if (!time) return;
        setError("");
        if (mode === "originals") {
            setView("suggested");
        } else {
            setBriefingBatch(Date.now());
            setView("briefing");
        }
        window.scrollTo(0, 0);
    }

    async function customize() {
        if (!time || loading) return;
        setLoading(true);
        setError("");
        try {
            setPack(await getRecommendations({
                time_budget: time,
                topic: topic.trim() || undefined,
                content_type: type || undefined,
            }));
            setView("customize");
        } catch (error) {
            setError(error instanceof Error ? error.message : "Could not load custom picks.");
        } finally {
            setLoading(false);
        }
    }

    async function openSavedRead(item: ArchiveItem) {
        if (opening) return;
        setOpening(item.content_id);
        setError("");
        try {
            setPack(await getArticleReadingPlan(item.content_id));
            setSelectedIds([]);
            setView("reading");
        } catch (error) {
            setError(error instanceof Error ? error.message : "Could not open this read.");
        } finally {
            setOpening(null);
        }
    }

    if (view === "home") {
        return (
            <ReadingDesk time={time} onTime={setTime} mode={mode} onMode={setMode} topic={topic}
                onTopic={setTopic} format={type} onFormat={setType} onStart={startSession}
                onRead={openSavedRead} error={error} opening={opening} />
        );
    }

    if (view === "reading" && pack) {
        return (
            <Reader
                key={pack.session_id}
                items={pack.items}
                resumePositions={pack.resume_positions}
                onEndSession={returnToDesk}
                onRequestRound2={selectedIds.length && time ? async () => {
                    setPack(await createManualSession({ content_ids: selectedIds, time_budget: time }));
                } : undefined}
            />
        );
    }

    if (view === "briefing" && time) {
        return (
            <main className="reading-desk">
                <div className="desk-wrap">
                    <DeskHeader />
                    <div className="desk-session-body">
                        <BriefingView batch={briefingBatch} request={{
                            time_budget: time,
                            topic: topic.trim() || undefined,
                            content_type: type || undefined,
                            include_reading_route: mode === "guided",
                        }} onBack={returnToDesk} />
                    </div>
                </div>
            </main>
        );
    }

    return (
        <main className="mx-auto min-h-screen w-full max-w-[740px] px-5 pb-14">
            <header className="mb-9 flex items-center justify-between border-b border-accent/15 py-5 sm:mb-12">
                <button onClick={returnToDesk} className="font-serif text-xl italic text-accent">TimeRead</button>
                <Link href="/archive" className="text-sm text-accent hover:underline">Library</Link>
            </header>
            {error && <p role="alert" className="mb-4 text-center text-sm text-red-400">{error}</p>}
            {view === "suggested" && time && (
                <AutoPackView timeBudget={time} topic={topic.trim() || undefined} contentType={type || undefined}
                    onStartReading={(suggested) => {
                        setSelectedIds([]);
                        setPack(suggested);
                        setView("reading");
                    }}
                    onCustomize={customize} customizing={loading} onBack={returnToDesk} />
            )}

            {view === "customize" && pack && time && (
                <>
                    <ReadingPack items={pack.items} targetTime={time}
                        onBeginSession={(result, contentIds) => {
                            setPack(result);
                            setSelectedIds(contentIds);
                            setView("reading");
                        }} />
                    <button className="btn-ghost mt-3 w-full" onClick={() => setView("suggested")}>Back to suggested pack</button>
                </>
            )}
        </main>
    );
}
