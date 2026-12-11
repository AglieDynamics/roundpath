"use server";

import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { accessRequests } from "@/db/schema";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";

const INTERESTS = ["founder_pro", "premium_review", "investor_pro", "investor_fund"] as const;

const schema = z.object({
  side: z.enum(["founder", "investor"]),
  name: z.string().trim().min(2, "Add your name").max(120),
  email: z.email("Use a valid work email").trim().toLowerCase().max(200),
  company: z.string().trim().min(2, "Add your company or fund").max(160),
  interest: z.enum(INTERESTS, "Pick what you want to try"),
  message: z.string().trim().max(1000, "Keep it under 1,000 characters").optional(),
});

export type RequestAccessState =
  | { status: "idle" }
  | { status: "success"; email: string }
  | {
      status: "error";
      message: string;
      fieldErrors: Partial<Record<keyof z.infer<typeof schema>, string>>;
      /** Echoed back so the form keeps what the person typed. */
      values: Record<string, string>;
    };

export async function requestAccess(
  _prev: RequestAccessState,
  formData: FormData,
): Promise<RequestAccessState> {
  const values: Record<string, string> = {};
  for (const key of ["side", "name", "email", "company", "interest", "message"]) {
    const v = formData.get(key);
    values[key] = typeof v === "string" ? v : "";
  }
  const parsed = schema.safeParse({ ...values, message: values.message || undefined });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      fieldErrors[key] ??= issue.message;
    }
    return { status: "error", message: "Check the highlighted fields.", fieldErrors, values };
  }

  const r = parsed.data;
  await getDb()
    .insert(accessRequests)
    .values(r)
    .onConflictDoUpdate({
      target: [accessRequests.email, accessRequests.side],
      set: { name: r.name, company: r.company, interest: r.interest, message: r.message ?? null },
    });

  after(async () => {
    try {
      await sendEmail({
        to: env.SALES_EMAIL,
        replyTo: r.email,
        subject: `Early access: ${r.company} (${r.side}, ${r.interest})`,
        text: [
          `${r.name} <${r.email}>`,
          `Company: ${r.company}`,
          `Side: ${r.side}`,
          `Interested in: ${r.interest}`,
          r.message ? `\n${r.message}` : "",
        ].join("\n"),
      });
    } catch (error) {
      // The request is already stored; the notification is best effort.
      console.error("Early-access notification email failed", error);
    }
  });

  return { status: "success", email: r.email };
}
