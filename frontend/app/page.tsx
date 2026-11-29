"use client";

import { useState } from "react";
import AutoPackView from "@/components/AutoPackView";
import BriefingView from "@/components/BriefingView";
import Reader from "@/components/Reader";
import ReadingOutcome from "@/components/ReadingOutcome";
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
        function finishReading() {
            if (!pick) {
                if (!pack?.resume_positions) { returnToDesk(); return; }
                setPick({ plan: pack, resume: false, opening: "", next_heading: null, cover_image: null });
            }
            setView("complete");
            window.scrollTo(0, 0);
        }

        return (
            <Reader
                key={pack.session_id}
                items={pack.items}
                resumePositions={pack.resume_positions}
                onEndSession={returnToDesk}
                nextSection={pick?.next_heading ?? undefined}
                onFinishSession={finishReading}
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
                    <ReadingOutcome pick={pick} onBack={returnToDesk}
                        onContinue={pick.next_heading ? () => { void openSavedRead(article); } : undefined}
                        opening={!!opening} error={error} />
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
        <main className="reading-desk">
            <div className="desk-wrap">
                <DeskHeader />
                <div className="desk-session-body mx-auto max-w-[740px]">
                    {error && <p role="alert" className="mb-4 text-center text-sm desk-error">{error}</p>}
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
                            <button className="desk-link mt-3" onClick={() => setView("suggested")}>Back to suggested pack</button>
                        </>
                    )}
                </div>
            </div>
        </main>
    );
}
