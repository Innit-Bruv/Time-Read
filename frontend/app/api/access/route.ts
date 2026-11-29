import { NextResponse } from "next/server";
import { exchangePrivateLink, ownerCookie, ownerSessionSeconds } from "@/lib/owner-access";

export async function POST(request: Request) {
    const body = await request.json().catch(() => null);
    const session = typeof body?.token === "string" && exchangePrivateLink(body.token);
    if (!session) return NextResponse.json({ detail: "This private link is invalid or expired." }, { status: 401 });
    const response = NextResponse.json({ ok: true });
    response.cookies.set(ownerCookie, session, {
        httpOnly: true,
        secure: new URL(request.url).protocol === "https:",
        sameSite: "lax",
        path: "/",
        maxAge: ownerSessionSeconds,
    });
    return response;
}
