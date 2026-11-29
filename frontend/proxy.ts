import { NextResponse, type NextRequest } from "next/server";
import { hasOwnerAccess } from "@/lib/owner-access";

export function proxy(request: NextRequest) {
    if (hasOwnerAccess(request.headers)) return NextResponse.next();
    return NextResponse.redirect(new URL("/demo", request.url));
}

export const config = { matcher: ["/", "/archive/:path*"] };
