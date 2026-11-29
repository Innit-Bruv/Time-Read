"use client";

import { useState, useEffect, useRef } from "react";
import { ingestContent, getContentStatus } from "@/lib/api";

type SaveState = "idle" | "saving" | "processing" | "ready" | "error";

export default function UrlIngestPanel({ onSaved }: { onSaved?: () => void }) {
    const [url, setUrl] = useState("");
    const [saveState, setSaveState] = useState<SaveState>("idle");
    const [errorMsg, setErrorMsg] = useState("");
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
            if (result.status === "ready") setSaveState("ready");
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
        ready: "Ready! Check your library.",
        error: errorMsg,
    }[saveState];

    return (
        <div className="space-y-4">
            <div className="flex items-center gap-3 text-accent">
                <h3 className="font-bold">Save a link</h3>
            </div>
            <input
                className="w-full bg-[#1f1b13] border border-accent/10 rounded-lg px-4 py-3 text-sm focus:ring-1 focus:ring-accent focus:border-accent outline-none text-slate-100"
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
            <button
                className={`w-full py-3 rounded-lg font-bold text-sm transition-all disabled:opacity-40 ${
                    saveState === "ready"
                        ? "bg-green-500/20 text-green-400 border border-green-500/30"
                        : "bg-accent text-[#0f0f0f] hover:opacity-90"
                }`}
                onClick={handleIngest}
                disabled={saveState === "saving" || saveState === "processing" || saveState === "ready" || !url.trim()}
            >
                {buttonLabel}
            </button>
        </div>
    );
}
