import type { NextRequest } from "next/server";
import { startMailConnection } from "@/lib/integrations/mail/oauth";

/** Starts connecting a Outlook mailbox: a form POST from Settings, Connections. */
export async function POST(request: NextRequest) {
  return startMailConnection("microsoft", request);
}
