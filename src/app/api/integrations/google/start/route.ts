import type { NextRequest } from "next/server";
import { startMailConnection } from "@/lib/integrations/mail/oauth";

/** Starts connecting a Gmail mailbox: a form POST from Settings, Connections. */
export async function POST(request: NextRequest) {
  return startMailConnection("google", request);
}
