"use client";

import Link from "next/link";
import { useState } from "react";
import AutoPackView from "@/components/AutoPackView";
import BriefingView from "@/components/BriefingView";
import Reader from "@/components/Reader";
import ReadingDesk, { DeskHeader, type DeskMode } from "@/components/ReadingDesk";
import ReadingPack from "@/components/ReadingPack";
import { createManualSession, getArticleReadingPlan, getRecommendations, type ReadingPick, type RecommendResponse } from "@/lib/api";
import "./reading-desk.css";

type View = "home" | "suggested" | "customize" | "reading" | "briefing" | "complete";

export default function Home() {
    const [view, setView] = useState<View>("home");
    const [time, setTime] = useState<number | null>(10);
    const [topic, setTopic] = useState("");
    const [type, setType] = useState("");
    const [briefingBatch, setBriefingBatch] = useState(0);
    const [loading, setLoading] = useState(false);
    const [opening, setOpening] = useState<string | null>(null);
    const [error, setError] = useState("");
    const [pack, setPack] = useState<RecommendResponse | null>(null);
    const [pick, setPick] = useState<ReadingPick | null>(null);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);

    function returnToDesk() {
        setError("");
        setPick(null);
        setView("home");
        window.scrollTo(0, 0);
    }

    function startSession(choice: DeskMode) {
        if (!time) return;
        setError("");
        setPick(null);
        if (choice === "originals") {
            setView("suggested");
        } else {
            setBriefingBatch(Date.now());
            setView("briefing");
        }
        window.scrollTo(0, 0);
    }

    function startPick(selection: ReadingPick) {
        if (opening) return;
        setSelectedIds([]);
        setPick(selection);
        setPack(selection.plan);
        setView("reading");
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

    async function openSavedRead(item: { content_id: string }) {
        if (opening) return;
        setOpening(item.content_id);
        setError("");
        try {
            setPack(await getArticleReadingPlan(item.content_id));
            setPick(null);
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
            <ReadingDesk time={time} onTime={setTime} topic={topic}
                onTopic={setTopic} format={type} onFormat={setType} onStart={startSession}
                onPick={startPick} onRead={openSavedRead} error={error} opening={opening} />
        );
    }

    if (view === "reading" && pack) {
        return (
            <Reader
                key={pack.session_id}
                items={pack.items}
                resumePositions={pack.resume_positions}
                onEndSession={returnToDesk}
                nextSection={pick?.next_heading ?? undefined}
                onFinishSession={pick ? () => { setView("complete"); window.scrollTo(0, 0); } : undefined}
                onRequestRound2={selectedIds.length && time ? async () => {
                    setPack(await createManualSession({ content_ids: selectedIds, time_budget: time }));
                } : undefined}
            />
        );
    }

    if (view === "complete" && pick) {
        const article = pick.plan.items[0];
        return (
            <main className="reading-desk">
                <div className="desk-wrap">
                    <DeskHeader />
                    <div className="desk-session-body desk-session-outcome">
                        <section className="desk-plan desk-plan-result desk-bookmark" aria-labelledby="read-outcome">
                            <h1 id="read-outcome" tabIndex={-1} ref={(heading) => { heading?.focus({ preventScroll: true }); }}>
                                {pick.next_heading ? "A good place to stop." : "Finished."}
                            </h1>
                            <p className="desk-bookmark-title">{article.title}</p>
                            {pick.next_heading && <p className="text-sm text-muted">Next section · <strong>{pick.next_heading}</strong></p>}
                            {error && <p className="desk-error" role="alert">{error}</p>}
                            <div className="desk-pick-actions">
                                <button className="desk-primary" type="button" onClick={returnToDesk}>Back to the desk</button>
                                {pick.next_heading && <button className="desk-link" type="button" disabled={!!opening}
                                    onClick={() => openSavedRead(article)}>{opening ? "Opening…" : "Keep reading"}</button>}
                            </div>
                        </section>
                    </div>
                </div>
            </main>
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
