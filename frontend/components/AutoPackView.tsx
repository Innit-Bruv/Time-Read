"use client";

import Link from "next/link";
import useSWR from "swr";
import PackTimeline from "@/components/PackTimeline";
import { getAutoPack, type RecommendResponse } from "@/lib/api";

interface AutoPackViewProps {
    timeBudget: number;
    topic?: string;
    contentType?: string;
    onStartReading: (pack: RecommendResponse) => void;
    onCustomize: () => void;
    onBack: () => void;
    customizing: boolean;
}

export default function AutoPackView({ timeBudget, topic, contentType, onStartReading,
    onCustomize, onBack, customizing }: AutoPackViewProps) {
    const { data: pack, error, isValidating } = useSWR(
        ["auto-pack", timeBudget, topic ?? "", contentType ?? ""],
        () => getAutoPack({ time_budget: timeBudget, topic, content_type: contentType }),
        { revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false, dedupingInterval: 0 },
    );

    return (
        <div className="space-y-5">
            {error ? (
                <div className="space-y-3 text-center">
                    <p role="alert" className="text-sm text-red-400">{error.message}</p>
                    <Link href="/archive" className="text-sm text-accent underline">Open library</Link>
                </div>
            ) : pack && !isValidating ? (
                <PackTimeline items={pack.items} totalMinutes={pack.total_estimated_time} targetMinutes={timeBudget}
                    onStartReading={() => onStartReading(pack)} onCustomize={onCustomize} customizing={customizing} />
            ) : (
                <p role="status" className="text-center text-muted">Building your pack…</p>
            )}
            <button className="btn-ghost w-full" onClick={onBack} disabled={customizing}>Change time or preferences</button>
        </div>
    );
}
