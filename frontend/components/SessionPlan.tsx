import type { BriefingResponse } from "@/lib/api";
import { formatReadingTime } from "@/lib/utils";

export type RouteProgress = "ready" | "saved" | "finished";

export default function SessionPlan({ edition, onRead, onNewSession, progress = "ready", busy }: {
    edition: BriefingResponse;
    onRead: () => void;
    onNewSession?: () => void;
    progress?: RouteProgress;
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
            {route && progress === "ready" && (
                <button type="button" className="desk-primary" disabled={busy} onClick={onRead}>
                    Start the reading route <span aria-hidden="true">→</span>
                </button>
            )}
            {route && progress !== "ready" && (
                <div className="space-y-2">
                    <p role="status" className="text-sm font-semibold">
                        {progress === "finished" ? "Reading route complete." : "Reading route paused."}
                    </p>
                    {onNewSession && <button type="button" className="desk-link text-sm" onClick={onNewSession}>Start a new session</button>}
                </div>
            )}
            {!route && <p className="text-sm text-muted">The briefing is ready. No cited excerpt fits the remaining time.</p>}
        </aside>
    );
}
