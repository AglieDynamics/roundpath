"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { inviteMemberAction } from "@/app/(app)/w/[slug]/settings/members/actions";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { INVITE_TTL_DAYS, MEMBER_ROLES, ROLE_LABEL } from "@/lib/members/rules";
import s from "./settings.module.css";

const ROLE_OPTIONS = MEMBER_ROLES.map((role) => ({ value: role, label: ROLE_LABEL[role] }));

/** Owner form to invite someone by email. `seatMessage` is set when no seat is free. */
export function InviteForm({ slug, seatMessage }: { slug: string; seatMessage: string | null }) {
  const [result, setResult] = useState<ActionResult<{ email: string; resent: boolean }> | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};
  const blocked = seatMessage != null;

  return (
    <form
      className={s.formStack}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        start(async () => {
          const next = await inviteMemberAction(slug, {
            email: String(data.get("inviteEmail") ?? ""),
            role: String(data.get("inviteRole") ?? ""),
          });
          setResult(next);
          if (next.ok) form.reset();
        });
      }}
    >
      {blocked ? (
        <Alert tone="warn" title="No free seats">
          {seatMessage} <Link href={`/w/${slug}/settings/billing`}>Go to billing</Link>
        </Alert>
      ) : null}
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      {result?.ok ? (
        <Alert tone="ok">
          {result.data.resent
            ? `${result.data.email} already had an invite, so we sent a fresh link.`
            : `Invite sent to ${result.data.email}.`}
        </Alert>
      ) : null}
      <div className={s.fieldRow}>
        <TextField
          label="Email"
          name="inviteEmail"
          type="email"
          autoComplete="off"
          spellCheck={false}
          placeholder="ana@fund.vc"
          required
          disabled={blocked}
          error={errors.email}
        />
        <SelectField label="Role" name="inviteRole" defaultValue="member" options={ROLE_OPTIONS} disabled={blocked} error={errors.role} />
      </div>
      <p className={s.muted}>
        Members edit the workspace’s data and viewers can only look. Owners also manage billing and members. The link
        in the email works for {INVITE_TTL_DAYS} days.
      </p>
      <div>
        <Button type="submit" disabled={pending || blocked} aria-busy={pending}>
          {pending ? "Sending invite…" : "Send invite"}
        </Button>
      </div>
    </form>
  );
}
