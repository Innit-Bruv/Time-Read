"use client";

import { useState, useRef } from "react";
import ArchiveList from "@/components/ArchiveList";
import RSSFeedInput from "@/components/RSSFeedInput";
import UrlIngestPanel from "@/components/UrlIngestPanel";
import Reader from "@/components/Reader";
import DeviceLink from "@/components/DeviceLink";
import { DeskHeader } from "@/components/ReadingDesk";
import "../reading-desk.css";
import { getArticleReadingPlan, type ArchiveItem, type RecommendResponse } from "@/lib/api";

export default function ArchivePage() {
    const [readingPlan, setReadingPlan] = useState<RecommendResponse | null>(null);
    const [loadingContentId, setLoadingContentId] = useState<string | null>(null);
    const [readError, setReadError] = useState<string | null>(null);
    const [uploadingPdf, setUploadingPdf] = useState(false);
    const [pdfMessage, setPdfMessage] = useState<{ type: "error" | "success"; text: string } | null>(null);
    const [isDragOver, setIsDragOver] = useState(false);
    const [refreshKey, setRefreshKey] = useState(0);
    const refresh = () => setRefreshKey((key) => key + 1);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handlePdfUpload = async (file: File) => {
        if (uploadingPdf) return;
        if (!file.name.toLowerCase().endsWith(".pdf")) {
            setPdfMessage({ type: "error", text: "Only PDF files are supported" });
            return;
        }
        if (file.size > 4 * 1024 * 1024) {
            setPdfMessage({ type: "error", text: "PDF uploads are limited to 4 MB. You can also save a public PDF link." });
            return;
        }
        setUploadingPdf(true);
        setPdfMessage(null);
        const formData = new FormData();
        formData.append("file", file);
        formData.append("title", file.name.replace(/\.pdf$/i, "").replace(/_/g, " "));
        try {
            const res = await fetch("/api/upload-pdf", { method: "POST", body: formData });
            const data = await res.json();
            if (!res.ok) throw new Error(data.detail || "Upload failed");
            setPdfMessage({ type: "success", text: `"${file.name}" saved to your library.` });
            refresh();
        } catch (err) {
            setPdfMessage({ type: "error", text: err instanceof Error ? err.message : "Upload failed" });
        } finally {
            setUploadingPdf(false);
            if (fileInputRef.current) fileInputRef.current.value = "";
        }
    };

    const handleSelectItem = async (item: ArchiveItem) => {
        if (item.status !== "ready") {
            setReadError(`"${item.title}" is still ${item.status} — check back in a moment.`);
            return;
        }
        setLoadingContentId(item.content_id);
        setReadError(null);
        try {
            setReadingPlan(await getArticleReadingPlan(item.content_id));
        } catch (err: unknown) {
            setReadError(err instanceof Error ? err.message : "Failed to load content");
        } finally {
            setLoadingContentId(null);
        }
    };

    if (readingPlan) {
        return (
            <Reader
                items={readingPlan.items}
                resumePositions={readingPlan.resume_positions}
                onEndSession={() => { setReadingPlan(null); refresh(); }}
            />
        );
    }

    return (
        <main className="reading-desk">
            <div className="desk-wrap">
                <DeskHeader inLibrary />
                <div className="desk-intro desk-library-intro"><h1>Your library.</h1></div>
                <div className="desk-grid">
                    <div>
                        {readError && (
                            <div role="alert" className="mb-6 desk-error">
                                {readError}{" "}
                                <button className="desk-link" type="button" onClick={() => setReadError(null)}>Dismiss</button>
                            </div>
                        )}
                        <ArchiveList refreshKey={refreshKey} onSelectItem={handleSelectItem} loadingContentId={loadingContentId} />
                    </div>
                    <aside className="desk-shelf desk-library-capture" aria-labelledby="capture-heading">
                        <div className="desk-shelf-heading"><h2 id="capture-heading">Add to your shelf</h2></div>
                        <div className="desk-save"><UrlIngestPanel onSaved={refresh} /></div>
                        <section className="desk-pdf" data-dragging={isDragOver}
                            onDragOver={(event) => { event.preventDefault(); setIsDragOver(true); }}
                            onDragLeave={() => setIsDragOver(false)}
                            onDrop={(event) => {
                                event.preventDefault();
                                setIsDragOver(false);
                                const file = event.dataTransfer.files[0];
                                if (file) void handlePdfUpload(file);
                            }}>
                            <h3 className="font-semibold">Upload a PDF</h3>
                            <p className="mt-1 text-sm text-muted">Drop a PDF with selectable text, up to 4 MB.</p>
                            <input ref={fileInputRef} type="file" accept=".pdf" className="hidden"
                                aria-label="PDF file" onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    if (file) void handlePdfUpload(file);
                                }} />
                            <button type="button" disabled={uploadingPdf} className="desk-link mt-3 text-sm"
                                onClick={() => fileInputRef.current?.click()}>
                                {uploadingPdf ? "Uploading…" : "Browse files"}
                            </button>
                            {pdfMessage && (
                                <p className={`mt-3 text-sm ${pdfMessage.type === "error" ? "desk-error" : "text-accent"}`}
                                    role={pdfMessage.type === "error" ? "alert" : "status"}>
                                    {pdfMessage.text}
                                </p>
                            )}
                        </section>
                        <RSSFeedInput onSaved={refresh} />
                        <DeviceLink />
                    </aside>
                </div>
            </div>
        </main>
    );
}
