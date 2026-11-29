"use client";

import { useState, useEffect, useRef } from "react";
import { ingestContent, getContentStatus } from "@/lib/api";

type SaveState = "idle" | "saving" | "processing" | "ready" | "error";

export default function UrlIngestPanel({ onSaved, onRead }: {
    onSaved?: () => void;
    onRead?: (contentId: string) => void;
}) {
    const [url, setUrl] = useState("");
    const [saveState, setSaveState] = useState<SaveState>("idle");
    const [errorMsg, setErrorMsg] = useState("");
    const [readyId, setReadyId] = useState<string | null>(null);
    const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const active = useRef(true);

    useEffect(() => {
        active.current = true;
        return () => {
            active.current = false;
            if (pollRef.current) clearInterval(pollRef.current);
        };
    }, []);

    function startPolling(contentId: string) {
        setSaveState("processing");
        let polls = 0;
        let checking = false;
        pollRef.current = setInterval(async () => {
            if (checking) return;
            checking = true;
            try {
                if (++polls > 30) {
                    if (pollRef.current) clearInterval(pollRef.current);
                    setSaveState("idle");
                    setErrorMsg("Processing is still underway. Check your library for updates.");
                    return;
                }
                const status = await getContentStatus(contentId);
                if (!active.current) return;
                if (status.status === "ready") {
                    if (pollRef.current) clearInterval(pollRef.current);
                    setReadyId(contentId);
                    setSaveState("ready");
                    onSaved?.();
                } else if (status.status === "failed") {
                    if (pollRef.current) clearInterval(pollRef.current);
                    setErrorMsg(status.error_message || "Processing failed");
                    setSaveState("error");
                }
            } catch {
                // A temporary network error can recover on the next poll.
            } finally {
                checking = false;
            }
        }, 2000);
    }

    async function handleIngest() {
        const trimmed = url.trim();
        if (!trimmed) return;
        if (pollRef.current) clearInterval(pollRef.current);


        setSaveState("saving");
        setErrorMsg("");
        try {
            const result = await ingestContent({ url: trimmed });
            if (!active.current) return;
            onSaved?.();
            if (result.status === "ready") {
                setReadyId(result.content_id);
                setSaveState("ready");
            }
            else startPolling(result.content_id);
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : "Failed to ingest content");
            setSaveState("error");
        }
    }

    const buttonLabel = {
        idle: "Save link",
        saving: "Saving...",
        processing: "Processing...",
        ready: "Ready ✓",
        error: "Save link",
    }[saveState];

    const statusColor = {
        idle: "",
        saving: "text-accent/70",
        processing: "text-accent/70",
        ready: "text-green-400",
        error: "text-red-400",
    }[saveState];

    const statusText = {
        idle: errorMsg,
        saving: "Saving...",
        processing: "Processing — this takes a few seconds",
        ready: "Ready to read.",
        error: errorMsg,
    }[saveState];

    return (
        <div className="url-ingest-panel space-y-3">
            <div className="flex items-center gap-3 text-accent">
                <h3 className="font-bold">Save a link</h3>
            </div>
            <input
                className="desk-capture-field w-full border rounded-md px-4 py-3 text-sm"
                placeholder="https://example.com/article"
                type="url"
                value={url}
                aria-label="Article URL"
                onChange={(e) => {
                    setUrl(e.target.value);
                    setSaveState("idle");
                    setErrorMsg("");
                }}
                onKeyDown={(e) => e.key === "Enter" && handleIngest()}
                disabled={saveState === "saving" || saveState === "processing"}
            />
            {statusText && (
                <p role={saveState === "error" ? "alert" : "status"} className={`text-xs ${statusColor}`}>{statusText}</p>
            )}
            {saveState === "ready" && readyId && onRead ? (
                <button className="desk-primary w-full" type="button" onClick={() => onRead(readyId)}>Open saved article</button>
            ) : <button
                type="button"
                className="desk-primary w-full"
                onClick={handleIngest}
                disabled={saveState === "saving" || saveState === "processing" || saveState === "ready" || !url.trim()}
            >
                {buttonLabel}
            </button>}
        </div>
    );
}
