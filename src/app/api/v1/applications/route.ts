import type { NextRequest } from "next/server";
import { createApplicationFromApi } from "@/lib/api/application-create";
import { listApplications } from "@/lib/api/data";
import { apiJson, handleApi, readQuery } from "@/lib/api/handler";
import { applicationListQuerySchema } from "@/lib/api/schemas";
import { loadApplicationResource } from "@/lib/intake/applications";

/** GET /api/v1/applications: newest first, filtered by status, fit score, stage, sector and date. */
export async function GET(request: NextRequest) {
  return handleApi(request, "read", async (api) =>
    apiJson(await listApplications(api.workspaceId, readQuery(request, applicationListQuerySchema))),
  );
}

/** POST /api/v1/applications: submit from the investor's own form (multipart deck or deckUrl). */
export async function POST(request: NextRequest) {
  return handleApi(request, "write", async (api) => {
    const id = await createApplicationFromApi(request, api);
    const application = await loadApplicationResource(api.workspaceId, id);
    if (!application) throw new Error("A just-created application could not be read back");
    const response = apiJson(application, 201);
    response.headers.set("Location", `/api/v1/applications/${id}`);
    return response;
  });
}
