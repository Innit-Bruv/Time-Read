import { forwardBackend } from "@/lib/backend";

export async function GET(request: Request, { params }: RouteContext<"/api/content/[contentId]/segments">) {
    const { contentId } = await params;
    return forwardBackend(request, `/content/${encodeURIComponent(contentId)}/segments`);
}
