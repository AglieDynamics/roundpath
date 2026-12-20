import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { apiJson, handleApi, readId } from "@/lib/api/handler";
import { loadApplicationDetailResource } from "@/lib/intake/review-request";

/** GET /api/v1/applications/{id}: validation results, fit score, the scorecard order's state and the human review. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/v1/applications/[id]">) {
  return handleApi(request, "read", async (api) => {
    const id = readId((await params).id, "Application");
    const application = await loadApplicationDetailResource(api.workspaceId, id);
    if (!application) throw new ApiError("not_found", "Application not found.");
    return apiJson(application);
  });
}
