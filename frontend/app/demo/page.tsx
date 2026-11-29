"use client";

import { useState } from "react";
import Link from "next/link";
import Reader from "@/components/Reader";
import ReadingOutcome from "@/components/ReadingOutcome";
import { PickCard } from "@/components/ReadingDesk";
import type { ReadingPick, SegmentResponse } from "@/lib/api";
import "../reading-desk.css";

const samples = [
    {
        title: "The books people leave on trains",
        text: `On the last train north, a copy of an old atlas lay open to a map of the sea. There was no name in the front. A receipt marked the place where the Atlantic ended and the index began.

The receipt was for two pears and a spool of blue thread. It was the kind of detail you can only learn by accident. If the passenger had written an inscription, they might have told us who gave them the atlas. The receipt told us what they needed on an ordinary Tuesday.

## A shelf for what turns up

At the terminus, station staff put the atlas on a trolley alongside two paperbacks and a crossword book. Someone had written PLEASE TAKE ONE on an index card. The trolley was a library with a peculiarly relaxed acquisitions policy. There were no new releases, and the geography section could disappear in an afternoon.

I came back the following week and the atlas was gone. In its place sat a book about roses in a language I couldn't read. Its previous owner had drawn a tiny arrow beside a picture of a white rose. Nothing else in the book bore a mark.

I took it home. One day I might learn what the caption says. For now I'm happy to have the arrow. It is a stranger's recommendation, pared down to its smallest possible form: look here.

The next time I went through the station, I left a paperback of my own. I didn't write my name in it. I put an old ticket between the pages at the passage where a character misunderstands a joke and spends the rest of the evening laughing about something that never happened.

I stood back for long enough to watch someone wheel a suitcase past the trolley, double back, and pick up the book. Then I went to catch my train. I don't know where they started reading.`,
    },
    {
        title: "The city just after rain",
        text: `The street looked newly assembled. A puddle below the bakery said the sky was pink, even though the real sky, above the roofs, still looked grey.

For ten minutes, the usual sounds belonged to different objects. The gutter clicked. A bus sighed against the curb. Everybody's footsteps had a second, wetter footstep underneath.

Then the shopkeeper came out with a broom. He pushed the pink sky into the drain, propped open the door, and went back to work. By lunchtime there was no way to tell where it had been.`,
    },
];

const reads = samples.map(({ title, text }, index) => {
    const id = `sample-${index}`;
    const words = text.split(/\s+/).filter((token) => /[a-z0-9]/i.test(token));
    const estimated = words.length / 200;
    const segment: SegmentResponse = {
        segment_id: id, content_id: id, title, text, author: null, source: "TimeRead sample", url: "",
        content_type: "article", segment_index: 0, total_segments: 1, estimated_time: estimated,
        word_count: words.length, cover_image: null, publish_date: null,
    };
    const pick: ReadingPick = {
        plan: {
            session_id: id, total_estimated_time: estimated,
            items: [{
                content_id: id, segment_id: id, title, source: null, author: null, content_type: "article",
                estimated_time: estimated, segment_index: 0, total_segments: 1, is_continuation: false,
            }],
        },
        resume: false,
        opening: text.split("\n\n")[0],
        next_heading: null,
        cover_image: null,
    };
    return { pick, segment };
});

export default function DemoPage() {
    const [view, setView] = useState<"home" | "reading" | "finished">("home");
    const [time, setTime] = useState(3);
    const [other, setOther] = useState(false);
    const fits = reads.filter(({ pick }) => pick.plan.total_estimated_time <= time);
    const selection = fits[other ? 1 : 0] ?? fits[0];

    function returnToDesk() {
        setView("home");
        window.scrollTo(0, 0);
    }

    if (view === "reading" && selection) {
        return <Reader items={selection.pick.plan.items} segmentOverride={{ [selection.segment.segment_id]: selection.segment }}
            onEndSession={returnToDesk} onFinishSession={() => { setView("finished"); window.scrollTo(0, 0); }} />;
    }

    return (
        <main className="reading-desk">
            <div className="desk-wrap">
                <header className="desk-header">
                    <Link href="/demo" className="desk-wordmark" aria-label="TimeRead demo">Time<span>Read</span></Link>
                    <nav aria-label="Demo navigation"><Link href="/access?from=demo">Private library <span aria-hidden="true">↗</span></Link></nav>
                </header>
                {view === "finished" && selection ? <ReadingOutcome pick={selection.pick} onBack={returnToDesk} /> : (
                    <>
                        <div className="desk-intro desk-now-intro"><h1>Try a sample read.</h1></div>
                        <div className="desk-demo-now desk-now">
                            <fieldset>
                                <legend className="desk-label">How much time do you have?</legend>
                                <div className="desk-times desk-demo-times">
                                    {[1, 2, 3].map((minutes) => (
                                        <label className="desk-choice desk-time" key={minutes}>
                                            <input type="radio" name="sample-time" checked={minutes === time}
                                                onChange={() => { setTime(minutes); setOther(false); }} />
                                            <span><strong>{minutes}</strong> <small>min</small></span>
                                        </label>
                                    ))}
                                </div>
                            </fieldset>
                            <div aria-live="polite">
                                <PickCard key={selection.pick.plan.session_id} pick={selection.pick} sample onRead={() => setView("reading")} />
                            </div>
                            {fits.length > 1 && (
                                <button className="desk-link justify-self-start" type="button" onClick={() => setOther(!other)}>Another pick</button>
                            )}
                        </div>
                    </>
                )}
            </div>
        </main>
    );
}
