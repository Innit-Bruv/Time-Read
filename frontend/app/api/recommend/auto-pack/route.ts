import { forwardBackend } from "@/lib/backend";

export async function POST(request: Request) {
    return forwardBackend(request, "/recommend/auto-pack");
}
