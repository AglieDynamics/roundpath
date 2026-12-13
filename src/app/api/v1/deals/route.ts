import type { NextRequest } from "next/server";
import { createDeal, listDeals } from "@/lib/api/data";
import { apiJson, handleApi, readJson, readQuery } from "@/lib/api/handler";
import { dealCreateSchema, dealListQuerySchema } from "@/lib/api/schemas";

/** GET /api/v1/deals: newest first, optionally one stage. */
export async function GET(request: NextRequest) {
  return handleApi(request, "read", async (api) => apiJson(await listDeals(api.workspaceId, readQuery(request, dealListQuerySchema))));
}

/** POST /api/v1/deals */
export async function POST(request: NextRequest) {
  return handleApi(request, "write", async (api) =>
    apiJson(await createDeal(api.workspaceId, await readJson(request, dealCreateSchema), api.actor), 201),
  );
}
