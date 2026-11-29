"use client";

import type { RecommendItem } from "@/lib/api";
import { formatReadingTime } from "@/lib/utils";

export default function PackTimeline({ items, totalMinutes, targetMinutes, onCustomize, onStartReading, customizing }: {
    items: RecommendItem[];
    totalMinutes: number;
    targetMinutes: number;
    onCustomize: () => void;
    onStartReading: () => void;
    customizing?: boolean;
}) {
    const reads = new Map<string, { title: string; source: string | null; minutes: number }>();
    for (const item of items) {
        const existing = reads.get(item.content_id);
        if (existing) existing.minutes += item.estimated_time;
        else reads.set(item.content_id, { title: item.title, source: item.source, minutes: item.estimated_time });
    }

    return (
        <section className="desk-plan desk-plan-result" aria-labelledby="pack-heading">
            <h1 id="pack-heading">Reading pack.</h1>
            <p className="text-sm text-muted">{formatReadingTime(totalMinutes)} planned · {targetMinutes} min available</p>
            <ul className="desk-pack-list">
                {[...reads].map(([id, read]) => (
                    <li key={id}>
                        <div>
                            <h2>{read.title}</h2>
                            {read.source && <p className="text-xs text-muted">{read.source}</p>}
                        </div>
                        <span className="text-sm text-muted">{formatReadingTime(read.minutes)}</span>
                    </li>
                ))}
            </ul>
            <div className="desk-pick-actions">
                <button className="desk-primary" onClick={onStartReading} disabled={customizing}>
                    Start reading <span aria-hidden="true">→</span>
                </button>
                <button className="desk-link" onClick={onCustomize} disabled={customizing}>
                    {customizing ? "Loading library…" : "Customize pack"}
                </button>
            </div>
        </section>
    );
}
