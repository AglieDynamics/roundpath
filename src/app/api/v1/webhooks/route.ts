import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { apiJson, handleApi, readJson } from "@/lib/api/handler";
import { webhookEndpointResource } from "@/lib/api/resources";
import { webhookCreateSchema } from "@/lib/api/schemas";
import { EndpointProblem, createEndpoint, listEndpoints } from "@/lib/webhooks/endpoints";

/** GET /api/v1/webhooks */
export async function GET(request: NextRequest) {
  return handleApi(request, "read", async (api) => {
    const endpoints = await listEndpoints(api.workspaceId);
    return apiJson({ data: endpoints.map(webhookEndpointResource), nextCursor: null });
  });
}

/** POST /api/v1/webhooks: the signing secret is in this response only. */
export async function POST(request: NextRequest) {
  return handleApi(request, "write", async (api) => {
    const input = await readJson(request, webhookCreateSchema);
    try {
      const { endpoint, secret } = await createEndpoint(api.workspaceId, input, api.actor);
      return apiJson({ ...webhookEndpointResource(endpoint), secret }, 201);
    } catch (error) {
      if (error instanceof EndpointProblem) {
        throw new ApiError("validation_failed", error.message, error.field ? [{ field: error.field, message: error.message }] : undefined);
      }
      throw error;
    }
  });
}
