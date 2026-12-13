import type { NextRequest } from "next/server";
import { listCompanyUpdates } from "@/lib/api/data";
import { apiJson, handleApi, readId, readQuery } from "@/lib/api/handler";
import { pageQuerySchema } from "@/lib/api/pagination";

/** GET /api/v1/companies/{id}/updates: a portfolio company's monthly updates, newest first. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/v1/companies/[id]/updates">) {
  return handleApi(request, "read", async (api) => {
    const id = readId((await params).id, "Company");
    return apiJson(await listCompanyUpdates(api.workspaceId, id, readQuery(request, pageQuerySchema)));
  });
}
