"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { ElementContent, Root } from "hast";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getSegment, trackReading, type RecommendItem, type SegmentResponse } from "@/lib/api";
import { buildReadingPage, groupReads } from "@/lib/reader-content";
import { formatReadingTime } from "@/lib/utils";
import "@/app/reader.css";

interface ReaderProps {
    items: RecommendItem[];
    resumePositions?: Record<string, number>;
    onEndSession: () => void;
    onFinishSession?: () => void;
    nextSection?: string;
    onRequestRound2?: () => Promise<void>;
    segmentOverride?: Record<string, SegmentResponse>;
}

type Appearance = { theme: "paper" | "night"; size: number };

const appearanceCookie = "timeread-reader";
const defaultAppearance: Appearance = { theme: "paper", size: 20 };
const checkpoints = new Set(["p", "li", "pre", "tr", "h1", "h2", "h3", "h4", "h5", "h6"]);
const articleDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

function readAppearance(): Appearance {
    if (typeof document === "undefined") return defaultAppearance;
    const value = document.cookie.split("; ").find((entry) => entry.startsWith(`${appearanceCookie}=`));
    const [theme, size] = value?.slice(appearanceCookie.length + 1).split(".") ?? [];
    const pixels = Number(size);
    return {
        theme: theme === "night" ? "night" : "paper",
        size: Number.isInteger(pixels) && pixels >= 16 && pixels <= 28 ? pixels : defaultAppearance.size,
    };
}

function elementText(node: ElementContent): string {
    if (node.type === "text") return node.value;
    return node.type === "element" ? node.children.map(elementText).join("") : "";
}

function normalizeHeading(text: string): string {
    return text.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

function prepareArticle(title: string) {
    return (tree: Root) => {
        const opening = tree.children.findIndex((node) => node.type === "element");
        const heading = tree.children[opening];
        if (heading?.type === "element" && heading.tagName === "h1"
            && normalizeHeading(elementText(heading)) === normalizeHeading(title)) {
            tree.children.splice(opening, 1);
        }
        for (const child of tree.children) {
            if (child.type === "element" && child.position) {
                child.properties.dataReadingLine = child.position.end.line;
                for (const item of child.children) {
                    if (item.type === "element" && item.position && checkpoints.has(item.tagName)) {
                        item.properties.dataReadingLine = item.position.end.line;
                    }
                }
            }
        }
    };
}

function webUrl(value: string, base?: string): string | undefined {
    try {
        const url = new URL(value, base);
        if (url.protocol === "http:" || url.protocol === "https:") return url.href;
    } catch { /* Uploaded documents use a non-web source identifier. */ }
    return undefined;
}

const ReaderMarkdown = memo(function ReaderMarkdown({ markdown, source, title }: { markdown: string; source: string; title: string }) {
    return (
        <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={[[prepareArticle, title]]}
            urlTransform={(value, key) => {
                if (key === "href" && (value.startsWith("#") || value.startsWith("mailto:"))) return value;
                return webUrl(value, source) ?? "";
            }}
            components={{
                a: ({ href, children, id, ...props }) => {
                    const fragment = href?.startsWith("#");
                    return <a href={href || undefined} id={id} aria-label={props["aria-label"]} aria-describedby={props["aria-describedby"]}
                        target={fragment ? undefined : "_blank"} rel={fragment ? undefined : "noreferrer"}>{children}</a>;
                },
                img: ({ src, alt, title }) => src ? (
                    // eslint-disable-next-line @next/next/no-img-element -- Publisher images use arbitrary hosts.
                    <img src={src} alt={alt ?? ""} title={title} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                ) : null,
                table: ({ children, node }) => (
                    <div className="reader-table" role="region" aria-label="Article table" tabIndex={0}
                        data-reading-line={node?.position?.end.line}>
                        <table>{children}</table>
                    </div>
                ),
            }}
        >{markdown}</ReactMarkdown>
    );
});

function ReadingSettings({ appearance, onChange }: { appearance: Appearance; onChange: (value: Appearance) => void }) {
    return (
        <details className="reader-settings">
            <summary aria-label="Reading settings">Aa</summary>
            <div className="reader-settings-panel">
                <fieldset>
                    <legend>Appearance</legend>
                    <div className="reader-settings-group">
                        {(["paper", "night"] as const).map((theme) => (
                            <button type="button" key={theme} aria-pressed={appearance.theme === theme}
                                onClick={() => onChange({ ...appearance, theme })}>
                                {theme === "paper" ? "Paper" : "Night"}
                            </button>
                        ))}
                    </div>
                </fieldset>
                <fieldset>
                    <legend>Text size</legend>
                    <div className="reader-settings-group">
                        <button type="button" aria-label="Decrease text size" disabled={appearance.size <= 16}
                            onClick={() => onChange({ ...appearance, size: appearance.size - 2 })}>A−</button>
                        <output aria-label="Current text size">{appearance.size} px</output>
                        <button type="button" aria-label="Increase text size" disabled={appearance.size >= 28}
                            onClick={() => onChange({ ...appearance, size: appearance.size + 2 })}>A+</button>
                    </div>
                </fieldset>
            </div>
        </details>
    );
}

export default function Reader({ items, resumePositions, onEndSession, onFinishSession, nextSection, onRequestRound2, segmentOverride }: ReaderProps) {
    const [index, setIndex] = useState(0);
    const [appearance, setAppearance] = useState(readAppearance);
    const { groups, totalTime } = useMemo(() => groupReads(items), [items]);
    const group = groups[index];

    function changeAppearance(value: Appearance) {
        setAppearance(value);
        document.cookie = `${appearanceCookie}=${value.theme}.${value.size}; Path=/; Max-Age=31536000; SameSite=Lax`;
    }

    if (!group) return null;

    return (
        <ReadingArticle
            key={group.items[0].segment_id}
            items={group.items}
            index={index}
            count={groups.length}
            totalTime={totalTime}
            articleMinutes={group.minutes}
            completedTime={group.startsAt}
            appearance={appearance}
            onAppearance={changeAppearance}
            nextItem={groups[index + 1]?.items[0]}
            nextSection={index + 1 === groups.length ? nextSection : undefined}
            onNext={() => index + 1 === groups.length ? (onFinishSession ?? onEndSession)() : setIndex(index + 1)}
            onExit={onEndSession}
            onRequestRound2={onRequestRound2}
            resumePositions={resumePositions}
            previews={segmentOverride}
        />
    );
}

function ReadingArticle({
    items, index, count, totalTime, articleMinutes, completedTime, appearance, onAppearance,
    nextItem, nextSection, onNext, onExit, onRequestRound2, resumePositions, previews,
}: {
    items: RecommendItem[];
    index: number;
    count: number;
    totalTime: number;
    articleMinutes: number;
    completedTime: number;
    appearance: Appearance;
    onAppearance: (value: Appearance) => void;
    nextItem?: RecommendItem;
    nextSection?: string;
    onNext: () => void;
    onExit: () => void;
    onRequestRound2?: () => Promise<void>;
    resumePositions?: Record<string, number>;
    previews?: Record<string, SegmentResponse>;
}) {
    const [segments, setSegments] = useState<Record<string, SegmentResponse>>(() => previews ?? {});
    const [loadError, setLoadError] = useState("");
    const [attempt, setAttempt] = useState(0);
    const [saveError, setSaveError] = useState("");
    const [saving, setSaving] = useState(false);
    const [heroFailed, setHeroFailed] = useState(false);
    const [paragraphsRead, setParagraphsRead] = useState(0);
    const loaded = useRef(segments);
    const navigating = useRef(false);
    const mounted = useRef(false);
    const observed = useRef(0);
    const saved = useRef<Record<string, number>>({ ...resumePositions });
    const saveQueue = useRef<Promise<void>>(Promise.resolve());
    const startedAt = useRef(0);
    const restoreTop = useRef<number | undefined>(undefined);
    const pendingResume = useRef(false);
    const resizeAnchor = useRef<{ element: HTMLElement; distance: number; fraction: number } | null>(null);
    const checkpointTimer = useRef<number | undefined>(undefined);
    const scrollFrame = useRef<number | undefined>(undefined);
    const bodyRef = useRef<HTMLElement>(null);
    const chromeRef = useRef<HTMLElement>(null);
    const scrollRef = useRef<HTMLDialogElement>(null);
    const item = items[0];
    const segment = segments[item.segment_id];
    const { sections, lineEnds, wordsThrough, markdown, resumeAt } = useMemo(
        () => buildReadingPage(items, segments, resumePositions), [items, segments, resumePositions],
    );
    const allLoaded = sections.length === items.length;
    const showArticle = Boolean(segment) && (allLoaded || resumeAt < lineEnds.length);
    const title = segment?.title ?? item.title;
    const original = segment && !previews ? webUrl(segment.url) : undefined;
    const cover = segment?.cover_image ? webUrl(segment.cover_image, segment.url) : undefined;
    const published = segment?.publish_date ? new Date(segment.publish_date) : undefined;
    const position = Math.max(resumeAt, paragraphsRead);
    const timeRead = sections.reduce((sum, section) => {
        const read = Math.min(section.length, Math.max(0, position - section.offset));
        const wordCount = wordsThrough[section.offset + section.length] - wordsThrough[section.offset];
        const readWords = wordsThrough[section.offset + read] - wordsThrough[section.offset];
        return sum + (wordCount ? readWords / wordCount : 0) * section.item.estimated_time;
    }, 0);
    const progress = totalTime ? (completedTime + timeRead) / totalTime : 0;

    useEffect(() => {
        mounted.current = true;
        const dialog = scrollRef.current;
        dialog?.showModal();
        return () => {
            mounted.current = false;
            dialog?.close();
            window.clearTimeout(checkpointTimer.current);
            if (scrollFrame.current !== undefined) window.cancelAnimationFrame(scrollFrame.current);
            scrollFrame.current = undefined;
        };
    }, []);

    useEffect(() => {
        if (previews) return;
        const controller = new AbortController();
        const pending = items.filter((entry) => !loaded.current[entry.segment_id]);

        async function loadArticle() {
            let cursor = 0;
            while (cursor < pending.length) {
                const batch = pending.slice(cursor, cursor + (cursor === 0 ? 1 : 6));
                cursor += batch.length;
                const results = await Promise.allSettled(batch.map((entry) => getSegment(entry.content_id, entry.segment_id, controller.signal)));
                if (controller.signal.aborted) return;

                let error: unknown;
                const next = { ...loaded.current };
                for (const result of results) {
                    if (result.status === "fulfilled") next[result.value.segment_id] = result.value;
                    else error = result.reason;
                }
                loaded.current = next;
                setSegments(next);
                if (error) {
                    setLoadError(error instanceof Error ? error.message : "Could not load this read.");
                    return;
                }
            }
        }
        void loadArticle();
        return () => controller.abort();
    }, [items, previews, attempt]);

    useLayoutEffect(() => {
        const scroller = scrollRef.current;
        if (!scroller || !showArticle) return;
        if (!startedAt.current) {
            startedAt.current = performance.now();
            observed.current = resumeAt;
        } else if (!pendingResume.current) {
            return;
        }
        if (!resumeAt) return;

        const previousLine = lineEnds[resumeAt - 1];
        const markers = Array.from(bodyRef.current?.querySelectorAll<HTMLElement>("[data-reading-line]") ?? []);
        const target = markers.find((marker) => Number(marker.dataset.readingLine) > previousLine);
        target?.scrollIntoView({ block: "start" });
        restoreTop.current = scroller.scrollTop;
        // A checkpoint at the end of the loaded text may need more room below it.
        pendingResume.current = !allLoaded && (!target || scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2);
    }, [showArticle, resumeAt, lineEnds, allLoaded]);

    useLayoutEffect(() => {
        const anchor = resizeAnchor.current;
        const scroller = scrollRef.current;
        const toolbar = chromeRef.current;
        if (!anchor || !scroller || !toolbar) return;

        resizeAnchor.current = null;
        const { top, height } = anchor.element.getBoundingClientRect();
        scroller.scrollTop += top + height * anchor.fraction - toolbar.getBoundingClientRect().bottom - anchor.distance;
        restoreTop.current = scroller.scrollTop;
    }, [appearance.size]);

    function changeReadingAppearance(value: Appearance) {
        const scroller = scrollRef.current;
        const toolbar = chromeRef.current;
        if (value.size !== appearance.size && scroller?.scrollTop && toolbar) {
            const line = toolbar.getBoundingClientRect().bottom;
            const markers = Array.from(bodyRef.current?.querySelectorAll<HTMLElement>("[data-reading-line]") ?? []);
            const element = markers.find((marker) => marker.getBoundingClientRect().bottom > line);
            if (element) {
                const { top, height } = element.getBoundingClientRect();
                const fraction = height > 0 ? Math.max(0, (line - top) / height) : 0;
                resizeAnchor.current = { element, fraction, distance: Math.max(0, top - line) };
            }
        }
        onAppearance(value);
    }

    function measureProgress() {
        const scroller = scrollRef.current;
        if (!scroller || pendingResume.current || scroller.scrollTop <= 0 || scroller.scrollTop === restoreTop.current) return 0;
        restoreTop.current = undefined;
        const viewport = scroller.getBoundingClientRect();
        const readingLine = viewport.top + viewport.height * 0.58;
        let lastLine = 0;
        for (const block of bodyRef.current?.querySelectorAll<HTMLElement>("[data-reading-line]") ?? []) {
            if (block.getBoundingClientRect().bottom <= readingLine) {
                lastLine = Math.max(lastLine, Number(block.dataset.readingLine));
            }
        }
        const firstUnread = lineEnds.findIndex((line) => line > lastLine);
        return firstUnread < 0 ? lineEnds.length : firstUnread;
    }

    function interruptResume() {
        pendingResume.current = false;
    }

    function saveProgress(read: number) {
        const pending = saveQueue.current.then(async () => {
            if (!startedAt.current || previews) return;
            const updates = sections.flatMap((section) => {
                const { item, start, offset, length, paragraphCount } = section;
                const previous = Math.max(saved.current[item.segment_id] ?? start, start);
                const end = start + Math.min(length, Math.max(0, read - offset));
                if (end <= previous) return [];
                const words = wordsThrough[offset + end - start] - wordsThrough[offset + previous - start];
                return [{ id: item.segment_id, end, completed: end === paragraphCount, words, paragraphs: end - previous }];
            });
            const newParagraphs = updates.reduce((sum, update) => sum + update.paragraphs, 0);
            const elapsed = performance.now() - startedAt.current;
            for (const update of updates) {
                const milliseconds = elapsed * update.paragraphs / newParagraphs;
                await trackReading({
                    segment_id: update.id,
                    time_spent: milliseconds / 1000,
                    words_read: update.words,
                    completed: update.completed,
                    paragraph_end: update.end,
                });
                saved.current[update.id] = update.end;
                startedAt.current += milliseconds;
            }
            if (updates.length && mounted.current) setSaveError("");
        });
        saveQueue.current = pending.catch(() => {});
        return pending;
    }

    function handleScroll() {
        if (!showArticle || scrollFrame.current !== undefined) return;
        scrollFrame.current = window.requestAnimationFrame(() => {
            scrollFrame.current = undefined;
            const read = measureProgress();
            if (read <= observed.current) return;
            observed.current = read;
            setParagraphsRead(read);
            if (previews || navigating.current) return;
            window.clearTimeout(checkpointTimer.current);
            // The end of the article is confirmed by its footer or Save & exit.
            const checkpoint = allLoaded ? Math.min(read, lineEnds.length - 1) : read;
            checkpointTimer.current = window.setTimeout(() => {
                void saveProgress(checkpoint).catch(() => {
                    if (mounted.current && !navigating.current) setSaveError("Couldn’t sync your place. Save & exit will retry.");
                });
            }, 2200);
        });
    }

    function followArticleFragment(event: MouseEvent<HTMLElement>) {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
        const href = event.target.closest('a[href^="#"]')?.getAttribute("href");
        if (!href) return;
        const target = document.getElementById(href.slice(1));
        if (!target || !event.currentTarget.contains(target)) return;
        event.preventDefault();
        pendingResume.current = false;
        if (target.tabIndex < 0) target.tabIndex = -1;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "start" });
        restoreTop.current = scrollRef.current?.scrollTop;
    }

    async function navigate(complete: boolean, action: () => void | Promise<void>) {
        if (navigating.current) return;
        navigating.current = true;
        window.clearTimeout(checkpointTimer.current);
        setSaving(true);
        setSaveError("");
        try {
            await saveProgress(complete ? lineEnds.length : Math.max(observed.current, measureProgress()));
            await action();
        } catch (error) {
            setSaveError(error instanceof Error ? error.message : "Could not save your place. Try again.");
        } finally {
            navigating.current = false;
            if (mounted.current) setSaving(false);
        }
    }

    function retry() {
        setLoadError("");
        setAttempt((count) => count + 1);
    }

    return (
        <dialog ref={scrollRef} aria-label="Reader" onScroll={handleScroll} className="reader-surface"
            onWheel={interruptResume} onTouchMove={interruptResume} onPointerDown={interruptResume} onKeyDown={interruptResume}
            onCancel={(event) => {
                event.preventDefault();
                const settings = event.currentTarget.querySelector<HTMLDetailsElement>(".reader-settings[open]");
                if (settings) {
                    settings.open = false;
                    settings.querySelector("summary")?.focus({ preventScroll: true });
                    return;
                }
                void navigate(false, onExit);
            }}
            data-theme={appearance.theme} style={{ fontSize: `${appearance.size / 16}rem` }}>
            <header className="reader-chrome" ref={chromeRef}>
                <nav className="reader-toolbar" aria-label="Reader controls">
                    <button type="button" className="reader-back" disabled={saving} onClick={() => navigate(false, onExit)}>
                        <span aria-hidden="true">←</span> Save &amp; exit
                    </button>
                    <div className="reader-location">
                        <span className="reader-wordmark">Time<span>Read</span></span>
                        {count > 1 && <span className="reader-count">{index + 1} of {count}</span>}
                    </div>
                    <ReadingSettings appearance={appearance} onChange={changeReadingAppearance} />
                </nav>
                <progress className="reader-progress" max={100} value={Math.min(100, Math.round(progress * 100))}
                    aria-label="Reading progress" />
                {saveError && <p role="alert" className="reader-notice">{saveError}</p>}
            </header>
            <div className="reader-page">
                {showArticle && segment ? (
                    <article aria-labelledby="reader-title">
                        <header className="reader-story-header">
                            {segment.source && <p className="reader-source">{segment.source}</p>}
                            <h1 id="reader-title">{title}</h1>
                            <div className="reader-byline">
                                {segment.author && <span className="reader-author">{segment.author}</span>}
                                {published && Number.isFinite(published.valueOf()) && (
                                    <time dateTime={published.toISOString()}>{articleDate.format(published)}</time>
                                )}
                                <span>{formatReadingTime(articleMinutes)} read</span>
                                {(item.is_continuation || resumeAt > 0) && <span>Continuing</span>}
                            </div>
                            {original && (
                                <a className="reader-original" href={original} target="_blank" rel="noreferrer">
                                    View original <span aria-hidden="true">↗</span>
                                </a>
                            )}
                        </header>
                        {cover && !heroFailed && !item.is_continuation && !markdown.includes(cover) && (
                            <figure className="reader-cover">
                                {/* eslint-disable-next-line @next/next/no-img-element -- Publisher images use arbitrary hosts. */}
                                <img src={cover} alt="" decoding="async" referrerPolicy="no-referrer"
                                    onError={() => setHeroFailed(true)} />
                            </figure>
                        )}
                        <section className="reader-text" ref={bodyRef} onClick={followArticleFragment} aria-label="Article text">
                            <ReaderMarkdown markdown={markdown} source={segment.url} title={title} />
                        </section>
                        {allLoaded ? (
                            <footer className="reader-end">
                                {nextItem && nextItem.content_id !== item.content_id && (
                                    <p className="reader-up-next">Up next <strong>{nextItem.title}</strong></p>
                                )}
                                {nextSection && <p className="reader-up-next">Next section <strong>{nextSection}</strong></p>}
                                {!nextSection && items.at(-1)?.paragraph_end != null && !nextItem && (
                                    <p className="reader-up-next">Your next session can pick up here.</p>
                                )}
                                <button type="button" className="reader-continue" disabled={saving} onClick={() => navigate(true, onNext)}>
                                    <span>{saving ? "Saving…" : nextItem
                                        ? nextItem.content_id === item.content_id ? "Continue reading" : "Next read"
                                        : nextSection ? "Stop here" : resumePositions ? "Finish article" : "Finish session"}</span>
                                    <span aria-hidden="true">→</span>
                                </button>
                                {!nextItem && onRequestRound2 && (
                                    <button type="button" className="reader-secondary" disabled={saving}
                                        onClick={() => navigate(true, onRequestRound2)}>
                                        Read another round
                                    </button>
                                )}
                            </footer>
                        ) : (
                            <div className="reader-end">
                                {loadError ? (
                                    <>
                                        <p role="alert">{loadError}</p>
                                        <button type="button" className="reader-secondary" onClick={retry}>Retry loading</button>
                                    </>
                                ) : (
                                    <p role="status">Loading more of this article…</p>
                                )}
                            </div>
                        )}
                    </article>
                ) : loadError ? (
                    <div className="reader-loading">
                        <p role="alert">{loadError}</p>
                        <button type="button" className="reader-secondary" onClick={retry}>Retry</button>
                    </div>
                ) : (
                    <div className="reader-loading" role="status">
                        <span>Loading article</span>
                        <h1>{title}</h1>
                        <div className="reader-loading-lines" aria-hidden="true"><i /><i /><i /></div>
                    </div>
                )}
            </div>
        </dialog>
    );
}
