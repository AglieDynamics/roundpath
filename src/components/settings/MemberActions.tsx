"use client";

import { useState, useTransition, type FormEvent } from "react";
import { changeRoleAction, removeMemberAction } from "@/app/(app)/w/[slug]/settings/members/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import { MEMBER_ROLES, ROLE_DESCRIPTION, ROLE_LABEL, type Role } from "@/lib/members/rules";
import s from "./settings.module.css";

type Member = { userId: string; name: string; role: Role };

function RoleForm({ slug, member, onDone }: { slug: string; member: Member; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const role = String(new FormData(e.currentTarget).get("role") ?? "");
    start(async () => {
      const result = await changeRoleAction(slug, { userId: member.userId, role });
      if (result.ok) onDone();
      else setError(result.error);
    });
  };

  return (
    <form className={s.formStack} onSubmit={submit}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <fieldset className={s.roles}>
        <legend>Role</legend>
        {MEMBER_ROLES.map((role) => (
          <label key={role} className={s.roleOption}>
            <input type="radio" name="role" value={role} defaultChecked={role === member.role} />
            <b>{ROLE_LABEL[role]}</b>
            <span>{ROLE_DESCRIPTION[role]}</span>
          </label>
        ))}
      </fieldset>
      <div className={s.dialogActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save role"}
        </Button>
      </div>
    </form>
  );
}

function RemoveConfirm({ slug, member, onDone }: { slug: string; member: Member; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className={s.formStack}>
      <p>
        {member.name} loses access to this workspace straight away. You can invite them again later; their seat frees
        up now.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className={s.dialogActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={pending}
          aria-busy={pending}
          onClick={() =>
            start(async () => {
              const result = await removeMemberAction(slug, member.userId);
              if (result.ok) onDone();
              else setError(result.error);
            })
          }
        >
          {pending ? "Removing…" : `Remove ${member.name}`}
        </Button>
      </div>
    </div>
  );
}

/** Owner controls on a member row: change role, and remove (not on your own row). */
export function MemberActions({ slug, member, isSelf }: { slug: string; member: Member; isSelf: boolean }) {
  const [open, setOpen] = useState<"role" | "remove" | null>(null);
  const close = () => setOpen(null);
  return (
    <div className={s.rowActions}>
      <Button variant="secondary" onClick={() => setOpen("role")} aria-label={`Change role for ${member.name}`}>
        Change role
      </Button>
      {isSelf ? null : (
        <Button variant="danger" onClick={() => setOpen("remove")} aria-label={`Remove ${member.name}`}>
          Remove
        </Button>
      )}
      <Dialog open={open === "role"} onClose={close} title={isSelf ? "Change your role" : `Change ${member.name}’s role`}>
        <RoleForm slug={slug} member={member} onDone={close} />
      </Dialog>
      {isSelf ? null : (
        <Dialog open={open === "remove"} onClose={close} title={`Remove ${member.name}?`}>
          <RemoveConfirm slug={slug} member={member} onDone={close} />
        </Dialog>
      )}
    </div>
  );
}
