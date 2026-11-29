import type { ReactNode } from "react";
import type { BriefingResponse } from "@/lib/api";
import { formatReadingTime } from "@/lib/utils";

export type RouteProgress = "ready" | "saved" | "finished";

function focusOutcome(heading: HTMLHeadingElement | null) {
    heading?.focus();
}

export function SessionOutcome({ edition, progress, onNewSession, children }: {
    edition: BriefingResponse;
    progress: Exclude<RouteProgress, "ready">;
    onNewSession: () => void;
    children: ReactNode;
}) {
    const finished = progress === "finished";
    const titles = new Map(edition.reading_route?.items.map((item) => [item.content_id, item.title]));
    return (
        <div className="desk-session-outcome">
            <section className="desk-plan desk-plan-result" aria-labelledby="session-outcome">
                <h1 id="session-outcome" tabIndex={-1} ref={focusOutcome}>
                    {finished ? "Session complete." : "Session paused."}
                </h1>
                <p className="text-sm text-muted">
                    {finished ? "You finished the planned excerpts from these reads." : "You left before the end of the reading route."}
                </p>
                {finished && <ul className="desk-plan-sources">{[...titles].map(([id, title]) => <li key={id}>{title}</li>)}</ul>}
                <button type="button" className="desk-primary" onClick={onNewSession}>Start a new session</button>
            </section>
            <details className="desk-review-briefing">
                <summary className="desk-link">Review the briefing</summary>
                {children}
            </details>
        </div>
    );
}

export default function SessionPlan({ edition, onRead, busy }: {
    edition: BriefingResponse;
    onRead: () => void;
    busy?: boolean;
}) {
    const route = edition.reading_route;
    const titles = [...new Map(route?.items.map((item) => [item.content_id, item.title]) ?? [])];
    const briefTime = edition.total_estimated_time;
    const readTime = route?.total_estimated_time ?? 0;
    const totalTime = briefTime + readTime;
    const briefWidth = briefTime / edition.time_budget * 100;
    const readWidth = readTime / edition.time_budget * 100;

    return (
        <aside className="desk-plan" aria-labelledby="desk-plan-heading">
            <div>
                <h2 id="desk-plan-heading">Your reading plan</h2>
                <p className="mt-2 text-sm text-muted">
                    {formatReadingTime(totalTime)} planned · {edition.time_budget} min available
                </p>
            </div>
            <div className="desk-track" aria-hidden="true">
                <span className="desk-track-brief" style={{ width: `${briefWidth}%` }} />
                <span className="desk-track-read" style={{ width: `${readWidth}%` }} />
            </div>
            <dl>
                <div className="desk-plan-row"><dt>Start with the briefing</dt><dd>{formatReadingTime(briefTime)}</dd></div>
                {route && <div className="desk-plan-row"><dt>Read the originals</dt><dd>{formatReadingTime(readTime)}</dd></div>}
            </dl>
            {titles.length > 0 && <ul className="desk-plan-sources">{titles.map(([contentId, title]) => <li key={contentId}>{title}</li>)}</ul>}
            {route && (
                <button type="button" className="desk-primary" disabled={busy} onClick={onRead}>
                    Start the reading route <span aria-hidden="true">→</span>
                </button>
            )}
            {!route && <p className="text-sm text-muted">The briefing is ready. No cited excerpt fits the remaining time.</p>}
        </aside>
    );
}
