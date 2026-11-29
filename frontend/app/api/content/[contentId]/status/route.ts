import { forwardBackend } from "@/lib/backend";

export async function GET(request: Request, { params }: RouteContext<"/api/content/[contentId]/status">) {
    const { contentId } = await params;
    return forwardBackend(request, `/content/${encodeURIComponent(contentId)}/status`, true);
}
