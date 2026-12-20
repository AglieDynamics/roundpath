import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { listShortlist } from "@/lib/directory/shortlist";
import { shortlistCsv } from "@/lib/directory/shortlist-model";
import { isoDate } from "@/lib/format";
import { clientIp } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";

/** Downloads the signed-in person's shortlist as CSV. Every export is audited. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL(`/sign-in?next=${encodeURIComponent("/shortlist")}`, request.url), {
      status: 303,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const rows = await listShortlist(user.id);
  const h = await headers();
  await recordAudit({
    actorType: "user",
    actorId: user.id,
    action: "shortlist.export",
    targetType: "shortlist",
    targetId: user.id,
    meta: { count: rows.length },
    ip: clientIp(h),
    userAgent: h.get("user-agent"),
  });

  // The byte-order mark makes Excel read the file as UTF-8.
  return new NextResponse(`﻿${shortlistCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="roundpath-shortlist-${isoDate(new Date())}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
