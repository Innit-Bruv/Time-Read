import type { ReadingPick } from "@/lib/api";

function focusHeading(heading: HTMLHeadingElement | null) {
    heading?.focus({ preventScroll: true });
}

export default function ReadingOutcome({ pick, onBack, onContinue, opening, error }: {
    pick: ReadingPick;
    onBack: () => void;
    onContinue?: () => void;
    opening?: boolean;
    error?: string;
}) {
    return (
        <div className="desk-session-body desk-session-outcome">
            <section className="desk-plan desk-plan-result desk-bookmark" aria-labelledby="read-outcome">
                <h1 id="read-outcome" tabIndex={-1} ref={focusHeading}>
                    {pick.next_heading ? "A good place to stop." : "Finished."}
                </h1>
                <p className="desk-bookmark-title">{pick.plan.items[0].title}</p>
                {pick.next_heading && <p className="text-sm text-muted">Next section · <strong>{pick.next_heading}</strong></p>}
                {error && <p className="desk-error" role="alert">{error}</p>}
                <div className="desk-pick-actions">
                    <button className="desk-primary" type="button" onClick={onBack}>Back to the desk</button>
                    {onContinue && <button className="desk-link" type="button" disabled={opening}
                        onClick={onContinue}>{opening ? "Opening…" : "Keep reading"}</button>}
                </div>
            </section>
        </div>
    );
}
