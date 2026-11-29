"use client";

import { useState } from "react";

export default function DeviceLink() {
    const [link, setLink] = useState("");
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);

    async function createLink() {
        setMessage("");
        setLink("");
        setBusy(true);
        try {
            const response = await fetch("/api/access/link", { method: "POST" });
            if (!response.ok) throw new Error("Could not create a private link.");
            const { token } = await response.json();
            setLink(new URL(`/access#${token}`, window.location.origin).href);
        } catch {
            setMessage("Couldn’t create a link. Try again.");
        } finally {
            setBusy(false);
        }
    }

    async function copyLink() {
        try {
            await navigator.clipboard.writeText(link);
            setMessage("Private link copied.");
        } catch {
            setMessage("Select the link above to copy it.");
        }
    }

    return (
        <details className="desk-preferences">
            <summary>Open on another device</summary>
            <p className="my-3 text-sm text-muted">Open the link on your other device within 15 minutes. Keep the link private.</p>
            {link && <input aria-label="Private device link" className="desk-capture-field mb-3 w-full rounded-md border p-2 text-sm"
                type="text" readOnly value={link} onFocus={(event) => event.currentTarget.select()} />}
            <div className="desk-pick-actions">
                {link && <button type="button" className="desk-primary" onClick={copyLink}>Copy link</button>}
                <button type="button" className={link ? "desk-link" : "desk-primary"} onClick={createLink} disabled={busy}>
                    {busy ? "Creating…" : link ? "Create a new link" : "Create private link"}
                </button>
            </div>
            {message && <p role="status" className="mt-2 text-sm text-muted">{message}</p>}
        </details>
    );
}
