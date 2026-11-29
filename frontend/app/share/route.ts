import { hasOwnerAccess } from "@/lib/owner-access";
import { forwardBackend } from "@/lib/backend";

export async function POST(request: Request) {
    const destination = new URL("/share", request.url);
    const form = await request.formData().catch(() => null);
    const text = [form?.get("url"), form?.get("text")].filter(Boolean).join(" ");
    const url = text.match(/https?:\/\/[^\s<>]+/i)?.[0];
    const title = form?.get("title");
    if (!url) {
        destination.searchParams.set("result", "missing");
    } else if (!hasOwnerAccess(request.headers)) {
        destination.searchParams.set("url", url);
        if (typeof title === "string") destination.searchParams.set("title", title);
    } else {
        const save = new Request(new URL("/api/ingest", request.url), {
            method: "POST",
            headers: { "Content-Type": "application/json", Cookie: request.headers.get("cookie") ?? "" },
            body: JSON.stringify({ url, title: typeof title === "string" ? title : undefined }),
        });
        const result = await forwardBackend(save, "/ingest");
        destination.searchParams.set("result", result.ok ? "saved" : "failed");
    }
    destination.pathname = "/share/result";
    return Response.redirect(destination, 303);
}

export function GET(request: Request) {
    const destination = new URL(request.url);
    destination.pathname = "/share/result";
    return Response.redirect(destination, 303);
}
