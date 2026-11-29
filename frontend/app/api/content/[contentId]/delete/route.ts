import { forwardBackend } from "@/lib/backend";

export async function DELETE(request: Request, { params }: RouteContext<"/api/content/[contentId]/delete">) {
    const { contentId } = await params;
    return forwardBackend(request, `/content/${encodeURIComponent(contentId)}`);
}
