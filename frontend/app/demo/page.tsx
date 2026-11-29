"use client";

import { useState } from "react";
import Link from "next/link";
import Reader from "@/components/Reader";
import BriefingEdition from "@/components/BriefingEdition";
import SessionPlan, { SessionOutcome, type RouteProgress } from "@/components/SessionPlan";
import "../reading-desk.css";
import type { BriefingResponse, RecommendItem, SegmentResponse } from "@/lib/api";

// ─── Fixture data ────────────────────────────────────────────────────────────
// Sample content, statically embedded.

const ARTICLE_1_TEXT = `Your reading list is a graveyard.

You know this. You've saved the same Substack post three times because you forgot you'd already saved it. You have browser tabs that are six months old. Your Pocket queue has 847 articles. Your Twitter bookmarks are a disaster.

This isn't a time management problem. You have time to scroll Twitter for forty-five minutes at 11pm. You have time to watch two episodes of something. You have time.

The problem is that your reading list has been designed like a to-do list — and it shouldn't be.

A to-do list works by accumulation. Items pile up. You work through them. Each item is roughly equivalent: an email to reply to, a form to fill in. The currency is completion.

Reading doesn't work that way. Reading is contextual. A piece about AI safety is fascinating when you're curious and pointless when you're mentally drained. A long Paul Graham essay rewards a quiet Sunday morning and fights you on a commute. A quick Twitter thread is perfect for three minutes at the coffee shop and wasteful when you have an hour free.

The mismatch between how we save content and how we actually read it is the root cause of the unread pile.

**The economics of saving**

Saving an article takes one second. A tap, a click, a keyboard shortcut. The friction is nearly zero. And so we save everything.

Reading that article takes five to twenty minutes. The friction is real — you need the right headspace, the right amount of time, the right device. And so we read almost nothing.

This creates an imbalance that only grows over time. The queue grows faster than it shrinks, and eventually you stop believing it represents anything actionable. It becomes a wishlist, not a plan.

The wishlist framing isn't wrong exactly — but it makes the problem worse. A wishlist doesn't demand action. It sits there, aspirational, fading into background noise. You stop seeing the articles. You lose the intent you had when you saved them.

**What actually happens when you have time**

Here's the moment: you have fifteen free minutes. Maybe it's a commute, a lunch break, a quiet evening. You want to read something.

You open your reading app. You're confronted with 200+ items. Some are months old. Some you vaguely remember saving. Some you have no memory of saving at all. You scroll. Nothing quite fits the mood, the time available, the mental energy you have. You spend six of your fifteen minutes deciding. You give up, or you open Twitter instead.

This is the real cost of the unread pile. It's not just that you're not reading — it's that the pile itself destroys the reading moments. The decision cost eats the available time.

**The fix isn't more organization**

The instinct is to organize. Create folders. Add tags. Build a Notion database with ratings and categories. This is almost always wrong.

Organization adds work at save-time (you have to categorize before you store) or at read-time (you have to navigate the taxonomy to find something). Either way, you're adding friction to the wrong side of the equation.

The thing that needs to happen isn't better filing. It's elimination of the selection step at read-time. When the reading window appears, you shouldn't be deciding what to read. You should already be reading.

The right model isn't a library. It's a queue with intelligence. Something that knows what you have, knows how long you have, and makes the call for you.

You open the app. You say: I have fifteen minutes. It says: here's what you're reading. You read.

That's the whole product.`;

const ARTICLE_2_TEXT = `Why your Pocket queue has 400 articles and you've read 12 of them this year.

A thread on the asymmetry of saving vs. reading.

---

Saving an article takes 1 second. Reading it takes 5–20 minutes.

This gap — the effort asymmetry — is why every reading list eventually becomes a graveyard. The queue grows faster than it can be consumed. Eventually it stops feeling like a plan and starts feeling like debt.

---

You save with intention: "I'll read this when I have time."

The problem isn't that you never have time. You're on your phone for 3+ hours a day. You have time.

The problem is that "having time" and "being in reading mode" rarely coincide. Time appears in five-minute cracks. Reading mode requires twenty minutes of focus. The windows don't match.

---

When you do have a proper free window — commute, lunch break, Sunday morning — you open the app and face 400 items.

You scroll. Nothing lands right. You're in a fifteen-minute mood but everything is thirty minutes. Or you're in a light mood but the queue is full of dense long-reads you saved on an ambitious Tuesday.

You spend the window deciding. Then the window closes.

---

This is the core failure: the selection step happens at the worst possible moment.

You have limited mental energy. You're in a time crunch. That's exactly when we expect you to sort through hundreds of items and pick the right one.

It's like asking someone to plan their meal from scratch right when they're hungriest. The cognitive load is highest exactly when capacity is lowest.

---

The fix isn't better organization.

Tags, folders, priority flags — these just push the work to save-time or add navigation overhead at read-time. You're still deciding. The anxiety is still there. The pile is still growing.

---

The fix is removing the decision entirely.

Tell the system how much time you have. Let it pick. Start reading.

Your job is to show up. The app's job is to have something ready.

---

That's the only design that actually solves the problem. Not a better inbox. Not smarter tags. Just: you have ten minutes, here's what you're reading, go.`;

interface DemoArticle {
    item: RecommendItem;
    segment: SegmentResponse;
}

const DEMO_ARTICLES: DemoArticle[] = [
    {
        item: {
            content_id: "demo-content-001",
            segment_id: "demo-segment-001",
            title: "Your Reading List Is Not a To-Do List",
            source: "TimeRead sample",
            author: null,
            content_type: "substack",
            estimated_time: 5,
            article_total_time: 5,
            segment_index: 0,
            total_segments: 1,
            is_continuation: false,
            paragraph_start: 0,
            paragraph_end: null,
        },
        segment: {
            segment_id: "demo-segment-001",
            content_id: "demo-content-001",
            title: "Your Reading List Is Not a To-Do List",
            author: null,
            source: "TimeRead sample",
            url: "https://every.to",
            content_type: "substack",
            segment_index: 0,
            total_segments: 1,
            estimated_time: 5,
            text: ARTICLE_1_TEXT,
            word_count: 1000,
            cover_image: null,
            publish_date: null,
        },
    },
    {
        item: {
            content_id: "demo-content-002",
            segment_id: "demo-segment-002",
            title: "Thread: Why your reading list never shrinks",
            source: "TimeRead sample",
            author: null,
            content_type: "twitter_thread",
            estimated_time: 3,
            article_total_time: 3,
            segment_index: 0,
            total_segments: 1,
            is_continuation: false,
            paragraph_start: 0,
            paragraph_end: null,
        },
        segment: {
            segment_id: "demo-segment-002",
            content_id: "demo-content-002",
            title: "Thread: Why your reading list never shrinks",
            author: null,
            source: "TimeRead sample",
            url: "https://twitter.com",
            content_type: "twitter_thread",
            segment_index: 0,
            total_segments: 1,
            estimated_time: 3,
            text: ARTICLE_2_TEXT,
            word_count: 600,
            cover_image: null,
            publish_date: null,
        },
    },
];

const SEGMENT_OVERRIDE: Record<string, SegmentResponse> = Object.fromEntries(
    DEMO_ARTICLES.map(({ segment }) => [segment.segment_id, segment])
);

type View = "home" | "reading" | "briefing";

function getDemoPackForBudget(budget: number): RecommendItem[] {
    let remainingWords = budget * 200;
    const selected: RecommendItem[] = [];
    for (const { item, segment } of DEMO_ARTICLES) {
        const paragraphs = segment.text.split("\n\n").map((block) => block.trim()).filter(Boolean);
        let wordCount = 0;
        let end = 0;
        for (const paragraph of paragraphs) {
            const words = paragraph.split(/\s+/).length;
            if (wordCount + words > remainingWords) break;
            wordCount += words;
            end++;
        }
        if (wordCount) {
            selected.push({ ...item, estimated_time: wordCount / 200, paragraph_end: end < paragraphs.length ? end : null });
            remainingWords -= wordCount;
        }
    }
    return selected;
}

function getDemoBriefing(budget: number): BriefingResponse {
    const evidence = [
        [0, "Saving an article takes one second."],
        [1, "Saving an article takes 1 second. Reading it takes 5–20 minutes."],
        [0, "The decision cost eats the available time."],
        [1, "the selection step happens at the worst possible moment."],
    ].map(([article, quote], index) => {
        const { segment } = DEMO_ARTICLES[Number(article)];
        const paragraphs = segment.text.split("\n\n");
        const paragraphIndex = paragraphs.findIndex((paragraph) => paragraph.includes(String(quote)));
        return {
            id: `sample-${index}`, text: paragraphs[paragraphIndex], quote: String(quote), title: segment.title,
            source: segment.source, content_id: segment.content_id, segment_index: 0, paragraph_index: paragraphIndex,
        };
    });
    const entries = [
        "Both pieces argue that saved reading piles up because saving costs seconds and reading costs minutes.",
        "They also identify a second cost. If you spend the first few minutes choosing, deciding what to read can use up the very window you wanted to read in.",
    ].map((text, index) => {
        const sources = evidence.slice(index * 2, index * 2 + 2);
        return {
            kind: "connection" as const,
            text,
            evidence_ids: sources.map((source) => source.id),
            evidence_quotes: Object.fromEntries(sources.map((source) => [source.id, source.quote])),
        };
    });
    return {
        mode: "synthesis",
        synthesis_available: false,
        time_budget: budget,
        total_estimated_time: entries.reduce((words, entry) => words + entry.text.split(/\s+/).length, 0) / 200,
        entries,
        evidence,
    };
}

export default function DemoPage() {
    const [view, setView] = useState<View>("home");
    const [timeBudget, setTimeBudget] = useState(5);
    const [routeProgress, setRouteProgress] = useState<RouteProgress>("ready");
    const edition = getDemoBriefing(timeBudget);
    const remaining = Math.floor((timeBudget - edition.total_estimated_time) * 200) / 200;
    const originals = getDemoPackForBudget(remaining);
    edition.reading_route = {
        session_id: "sample-route",
        total_estimated_time: originals.reduce((sum, item) => sum + item.estimated_time, 0),
        items: originals,
    };

    function returnToDemo() {
        setView("home");
        setRouteProgress("ready");
        window.scrollTo(0, 0);
    }

    if (view === "reading") {
        return (
            <Reader items={originals} segmentOverride={SEGMENT_OVERRIDE}
                onEndSession={() => { setRouteProgress("saved"); setView("briefing"); }}
                onFinishSession={() => { setRouteProgress("finished"); setView("briefing"); }} />
        );
    }

    return (
        <main className="reading-desk">
            <div className="desk-wrap">
                <header className="desk-header">
                    <Link href="/" className="desk-wordmark" aria-label="TimeRead home">Time<span>Read</span></Link>
                    <nav aria-label="Demo navigation"><Link href="/access">Private library <span aria-hidden="true">↗</span></Link></nav>
                </header>
                {view === "home" ? (
                    <>
                        <div className="desk-intro">
                            <h1>Try a reading session.</h1>
                            <p>Start with a sample briefing, then follow it into the original reads.</p>
                        </div>
                        <div className="desk-grid">
                            <form className="desk-setup"
                                onSubmit={(event) => { event.preventDefault(); setView("briefing"); window.scrollTo(0, 0); }}>
                                <fieldset>
                                    <legend className="desk-label">How much time do you have?</legend>
                                    <div className="desk-times desk-demo-times">
                                        {[5, 10, 15].map((minutes) => (
                                            <label className="desk-choice desk-time" key={minutes}>
                                                <input type="radio" name="sample-time" checked={minutes === timeBudget}
                                                    onChange={() => setTimeBudget(minutes)} />
                                                <span><strong>{minutes}</strong> <small>min</small></span>
                                            </label>
                                        ))}
                                    </div>
                                </fieldset>
                                <button className="desk-primary">
                                    Start sample session <span aria-hidden="true">→</span>
                                </button>
                            </form>
                            <aside className="desk-shelf" aria-labelledby="demo-shelf">
                                <div className="desk-shelf-heading"><h2 id="demo-shelf">On the sample shelf</h2></div>
                                <ul className="desk-demo-reads">
                                    {DEMO_ARTICLES.map(({ item }) => <li key={item.content_id}>{item.title}</li>)}
                                </ul>
                            </aside>
                        </div>
                    </>
                ) : routeProgress !== "ready" ? (
                    <div className="desk-session-body">
                        <SessionOutcome edition={edition} progress={routeProgress} onNewSession={returnToDemo}>
                            <BriefingEdition edition={edition} sample />
                        </SessionOutcome>
                    </div>
                ) : (
                    <div className="desk-session-body space-y-6">
                        <button className="desk-link text-sm" type="button" onClick={returnToDemo}>← Change time</button>
                        <div className="desk-session-grid">
                            <BriefingEdition edition={edition} sample />
                            <SessionPlan edition={edition} onRead={() => setView("reading")} />
                        </div>
                    </div>
                )}
            </div>
        </main>
    );
}
