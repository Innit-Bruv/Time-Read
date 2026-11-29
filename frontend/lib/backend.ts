import { timingSafeEqual } from "node:crypto";
import { auth } from "@/lib/auth";
import { isOwner } from "@/lib/auth.config";

const backendUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").trim().replace(/\/$/, "");
const backendSecret = process.env.INTERNAL_API_SECRET?.trim()
    || (process.env.NODE_ENV === "production" ? undefined : "dev-secret-change-me");

export async function canAccess(request: Request, allowCapture = false) {
    const captureToken = process.env.CAPTURE_API_TOKEN?.trim() || process.env.INTERNAL_API_SECRET?.trim();
    if (allowCapture && captureToken) {
        const value = request.headers.get("authorization") || "";
        const expected = Buffer.from(`Bearer ${captureToken}`);
        const supplied = Buffer.from(value);
        if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) return true;
    }
    return isOwner((await auth())?.user?.email);
}

export async function forwardBackend(request: Request, path: string, allowCapture = false) {
    if (!await canAccess(request, allowCapture)) {
        return Response.json({ detail: "Sign in to TimeRead or check your capture token." }, { status: 401 });
    }
    if (!backendSecret) {
        return Response.json({ detail: "TimeRead backend is not configured." }, { status: 503 });
    }

    const headers = new Headers({ Authorization: `Bearer ${backendSecret}` });
    const type = request.headers.get("content-type");
    if (type) headers.set("Content-Type", type);
    try {
        const upstream = await fetch(`${backendUrl}${path}${new URL(request.url).search}`, {
            method: request.method,
            headers,
            body: request.body ? await request.arrayBuffer() : undefined,
            cache: "no-store",
            signal: AbortSignal.timeout(55_000),
        });
        return new Response(upstream.body, {
            status: upstream.status,
            headers: {
                "Content-Type": upstream.headers.get("content-type") || "application/json",
                "Cache-Control": "private, no-store",
            },
        });
    } catch (error) {
        console.error("TimeRead backend request failed", error);
        return Response.json({ detail: "Could not reach TimeRead. Try again shortly." }, { status: 502 });
    }
}
