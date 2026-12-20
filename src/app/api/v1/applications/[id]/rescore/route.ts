import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { apiJson, handleApi, readId } from "@/lib/api/handler";
import { loadApplicationResource } from "@/lib/intake/applications";
import { rescoreApplication } from "@/lib/intake/scoring";

/** POST /api/v1/applications/{id}/rescore: a new fit score and scorecard. 409 while scoring runs. */
export async function POST(request: NextRequest, { params }: RouteContext<"/api/v1/applications/[id]/rescore">) {
  return handleApi(request, "write", async (api) => {
    const id = readId((await params).id, "Application");
    const result = await rescoreApplication(api.workspaceId, id, api.actor);
    if (result === "missing") throw new ApiError("not_found", "Application not found.");
    if (result === "busy") throw new ApiError("conflict", "This application is still being scored. Try again once scoring finishes.");
    const application = await loadApplicationResource(api.workspaceId, id);
    if (!application) throw new ApiError("not_found", "Application not found.");
    return apiJson(application, 202);
  });
}
