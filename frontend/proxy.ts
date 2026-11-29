import { NextResponse, type NextRequest } from "next/server";
import { hasOwnerAccess } from "@/lib/owner-access";

export function proxy(request: NextRequest) {
    const owner = hasOwnerAccess(request.headers);
    if (request.nextUrl.pathname === "/access") {
        if (owner && request.nextUrl.searchParams.get("from") === "demo") {
            return NextResponse.redirect(new URL("/", request.url));
        }
        return NextResponse.next();
    }
    if (owner) return NextResponse.next();
    return NextResponse.redirect(new URL("/demo", request.url));
}

export const config = { matcher: ["/", "/archive/:path*", "/access"] };
