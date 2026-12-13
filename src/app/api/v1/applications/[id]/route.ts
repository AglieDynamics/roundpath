import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { apiJson, handleApi, readId } from "@/lib/api/handler";
import { loadApplicationResource } from "@/lib/intake/applications";

/** GET /api/v1/applications/{id}: validation results, fit score and the scorecard order's state. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/v1/applications/[id]">) {
  return handleApi(request, "read", async (api) => {
    const id = readId((await params).id, "Application");
    const application = await loadApplicationResource(api.workspaceId, id);
    if (!application) throw new ApiError("not_found", "Application not found.");
    return apiJson(application);
  });
}
