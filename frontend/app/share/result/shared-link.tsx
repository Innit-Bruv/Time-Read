"use client";

import { useState } from "react";
import { ingestContent } from "@/lib/api";

export default function SharedLink({ url, title }: { url: string; title?: string }) {
    const [status, setStatus] = useState("");
    const [busy, setBusy] = useState(false);
    const [saved, setSaved] = useState(false);

    return (
        <>
            <p className="break-all text-sm text-muted">{title || url}</p>
            {!saved && <button className="btn-primary w-full" disabled={busy} onClick={async () => {
                setBusy(true);
                setStatus("");
                try {
                    const result = await ingestContent({ url, title });
                    setSaved(true);
                    setStatus(result.status === "ready" ? "Already in your library." : "Added to your library.");
                } catch (error) {
                    setStatus(error instanceof Error ? error.message : "Could not save this link.");
                } finally {
                    setBusy(false);
                }
            }}>{busy ? "Saving…" : "Save shared link"}</button>}
            {status && <p role="status">{status}</p>}
        </>
    );
}
