import { forwardBackend } from "@/lib/backend";

export async function POST(request: Request, { params }: RouteContext<"/api/content/[contentId]/undelete">) {
    const { contentId } = await params;
    return forwardBackend(request, `/content/${encodeURIComponent(contentId)}/undelete`);
}
