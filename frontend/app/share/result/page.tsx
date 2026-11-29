import Link from "next/link";
import { auth } from "@/lib/auth";
import { isOwner } from "@/lib/auth.config";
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
    const callback = new URLSearchParams();
    if (url) callback.set("url", url);
    if (title) callback.set("title", title);
    const signIn = `/auth/signin?${new URLSearchParams({ callbackUrl: `/share/result?${callback}` })}`;
    const owner = url && isOwner((await auth())?.user?.email);

    return (
        <main className="mx-auto max-w-md space-y-5 px-6 py-20 text-center">
            <h1 className="font-serif text-3xl text-accent">Save to TimeRead</h1>
            {result ? <p role="status">{messages[result] ?? messages.failed}</p> : url ? (
                owner ? <SharedLink url={url} title={title} /> : (
                    <Link href={signIn} className="btn-primary block">Sign in to save</Link>
                )
            ) : <p>{messages.missing}</p>}
            <Link href="/archive" className="text-sm text-accent underline">Open library</Link>
        </main>
    );
}
