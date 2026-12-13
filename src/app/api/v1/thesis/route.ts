import type { NextRequest } from "next/server";
import { getThesis, putThesis } from "@/lib/api/data";
import { apiJson, handleApi, readJson } from "@/lib/api/handler";
import { thesisInputSchema } from "@/lib/api/schemas";

/** GET /api/v1/thesis */
export async function GET(request: NextRequest) {
  return handleApi(request, "read", async (api) => apiJson(await getThesis(api.workspaceId)));
}

/** PUT /api/v1/thesis: replaces the whole thesis. */
export async function PUT(request: NextRequest) {
  return handleApi(request, "write", async (api) =>
    apiJson(await putThesis(api.workspaceId, await readJson(request, thesisInputSchema), api.actor)),
  );
}
