import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { apiJson, handleApi, readId, readJson } from "@/lib/api/handler";
import { applicationStatusUpdateSchema } from "@/lib/api/schemas";
import { loadApplicationResource } from "@/lib/intake/applications";
import { reviewApplication } from "@/lib/intake/triage";
import { APPLICATION_STATUS_LABEL } from "@/lib/intake/triage-rules";

/**
 * PATCH /api/v1/applications/{id}/status: screening (creates the deal), diligence, passed
 * (with a reason) or invested. An optional founderMessage is emailed to the founder.
 */
export async function PATCH(request: NextRequest, { params }: RouteContext<"/api/v1/applications/[id]/status">) {
  return handleApi(request, "write", async (api) => {
    const id = readId((await params).id, "Application");
    const body = await readJson(request, applicationStatusUpdateSchema);
    const result = await reviewApplication(
      { id: api.workspaceId, name: api.workspaceName },
      id,
      { to: body.status, passReason: body.status === "passed" ? (body.reason ?? null) : null, founderMessage: body.founderMessage ?? null },
      api.actor,
      null,
    );
    if (!result.ok && result.reason === "missing") throw new ApiError("not_found", "Application not found.");
    if (!result.ok) {
      throw new ApiError(
        "conflict",
        `An application in ${APPLICATION_STATUS_LABEL[result.from].toLowerCase()} can’t move to ${APPLICATION_STATUS_LABEL[body.status].toLowerCase()}.`,
      );
    }
    const application = await loadApplicationResource(api.workspaceId, id);
    if (!application) throw new ApiError("not_found", "Application not found.");
    return apiJson(application);
  });
}
