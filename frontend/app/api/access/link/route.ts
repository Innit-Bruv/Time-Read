import { createDeviceLinkToken, hasOwnerAccess } from "@/lib/owner-access";

export function POST(request: Request) {
    if (!hasOwnerAccess(request.headers)) {
        return Response.json({ detail: "Open your library on a connected device first." }, { status: 401 });
    }
    const credential = createDeviceLinkToken();
    if (!credential) return Response.json({ detail: "Could not create a private link." }, { status: 503 });
    return Response.json(credential, { headers: { "Cache-Control": "private, no-store" } });
}
