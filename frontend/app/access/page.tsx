"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export default function AccessPage() {
    const [status, setStatus] = useState("Opening your private library…");

    useEffect(() => {
        const token = window.location.hash.slice(1);
        if (!token) {
            void Promise.resolve().then(() => setStatus("Open your private TimeRead link to connect this browser."));
            return;
        }
        fetch("/api/access", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token }),
        }).then((response) => {
            if (!response.ok) {
                setStatus(response.status === 401 ? "This private link is invalid or expired." : "Could not open your library. Refresh to retry.");
                return;
            }
            window.history.replaceState(null, "", "/access");
            window.location.replace("/");
        }).catch(() => setStatus("Could not open your library. Refresh to retry."));
    }, []);

    return (
        <main className="mx-auto max-w-md space-y-5 px-6 py-20 text-center">
            <h1 className="font-serif text-3xl text-accent">TimeRead</h1>
            <p role="status">{status}</p>
            <Link href="/demo" className="text-sm text-accent underline">Try the public demo</Link>
        </main>
    );
}
