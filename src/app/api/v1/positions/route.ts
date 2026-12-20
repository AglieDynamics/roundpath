import type { NextRequest } from "next/server";
import { createPosition, listPositions } from "@/lib/api/data";
import { apiJson, handleApi, readJson, readQuery } from "@/lib/api/handler";
import { positionCreateSchema, positionListQuerySchema } from "@/lib/api/schemas";

/** GET /api/v1/positions: positions with their mark history. */
export async function GET(request: NextRequest) {
  return handleApi(request, "read", async (api) =>
    apiJson(await listPositions(api.workspaceId, readQuery(request, positionListQuerySchema))),
  );
}

/** POST /api/v1/positions */
export async function POST(request: NextRequest) {
  return handleApi(request, "write", async (api) =>
    apiJson(await createPosition(api.workspaceId, await readJson(request, positionCreateSchema), api.actor), 201),
  );
}
