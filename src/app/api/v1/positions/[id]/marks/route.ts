import type { NextRequest } from "next/server";
import { addMark } from "@/lib/api/data";
import { apiJson, handleApi, readId, readJson } from "@/lib/api/handler";
import { markCreateSchema } from "@/lib/api/schemas";

/** POST /api/v1/positions/{id}/marks: appends a mark and sends position.marked. */
export async function POST(request: NextRequest, { params }: RouteContext<"/api/v1/positions/[id]/marks">) {
  return handleApi(request, "write", async (api) => {
    const id = readId((await params).id, "Position");
    return apiJson(await addMark(api.workspaceId, id, await readJson(request, markCreateSchema), api.actor), 201);
  });
}
