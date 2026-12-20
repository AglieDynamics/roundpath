import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { apiNoContent, handleApi, readId } from "@/lib/api/handler";
import { deleteEndpoint } from "@/lib/webhooks/endpoints";

/** DELETE /api/v1/webhooks/{id}: removes the endpoint and its delivery history. */
export async function DELETE(request: NextRequest, { params }: RouteContext<"/api/v1/webhooks/[id]">) {
  return handleApi(request, "write", async (api) => {
    const id = readId((await params).id, "Webhook endpoint");
    if (!(await deleteEndpoint(api.workspaceId, id, api.actor))) throw new ApiError("not_found", "Webhook endpoint not found.");
    return apiNoContent();
  });
}
