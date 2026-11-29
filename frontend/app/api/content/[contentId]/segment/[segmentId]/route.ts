import { forwardBackend } from "@/lib/backend";

export async function GET(request: Request, { params }: RouteContext<"/api/content/[contentId]/segment/[segmentId]">) {
    const { contentId, segmentId } = await params;
    return forwardBackend(request, `/content/${encodeURIComponent(contentId)}/segment/${encodeURIComponent(segmentId)}`);
}
