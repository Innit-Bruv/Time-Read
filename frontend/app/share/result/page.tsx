import Link from "next/link";
import { headers } from "next/headers";
import { hasOwnerAccess } from "@/lib/owner-access";
import SharedLink from "./shared-link";

export default async function ShareResult({
    searchParams,
}: {
    searchParams: Promise<{ result?: string; url?: string; title?: string }>;
}) {
    const { result, url, title } = await searchParams;
    const messages: Record<string, string> = {
        saved: "Added to your library.",
        missing: "The share did not include a web link.",
        failed: "TimeRead could not save this link.",
    };
    const owner = url && hasOwnerAccess(await headers());

    return (
        <main className="mx-auto max-w-md space-y-5 px-6 py-20 text-center">
            <h1 className="font-serif text-3xl text-accent">Save to TimeRead</h1>
            {result ? <p role="status">{messages[result] ?? messages.failed}</p> : url ? (
                owner ? <SharedLink url={url} title={title} /> : (
                    <p>Open your private TimeRead link in this browser, then share the article again.</p>
                )
            ) : <p>{messages.missing}</p>}
            <Link href="/archive" className="text-sm text-accent underline">Open library</Link>
        </main>
    );
}
