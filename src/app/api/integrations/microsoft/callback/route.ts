import type { NextRequest } from "next/server";
import { finishMailConnection } from "@/lib/integrations/mail/oauth";

/** Where Microsoft sends the person back after they allow (or refuse) mailbox access. */
export async function GET(request: NextRequest) {
  return finishMailConnection("microsoft", request);
}
