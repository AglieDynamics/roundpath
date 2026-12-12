"use client";

import { useState, useTransition } from "react";
import {
  createDeckLinkAction,
  revokeDeckLinkAction,
  updateDeckLinkAction,
} from "@/app/(app)/w/[slug]/raise/decks/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Checkbox, SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import type { FieldErrors } from "@/lib/action-result";
import { isoDate } from "@/lib/format";
import {
  LINK_PASSWORD_MAX,
  LINK_PASSWORD_MIN,
  RECIPIENT_LABEL_MAX,
  endOfLocalDay,
  versionLabel,
} from "@/lib/raise/decks-rules";
import { CopyLinkButton } from "./CopyLinkButton";
import s from "./decks.module.css";

export type DeckOption = { id: string; label: string; version: number };
export type InvestorOption = { id: string; name: string; contactName: string | null };
export type EditableLink = {
  id: string;
  recipientLabel: string;
  hasPassword: boolean;
  requireEmail: boolean;
  allowDownload: boolean;
  expiresAt: Date | null;
};

type FormError = { error: string; fieldErrors: FieldErrors } | null;

const PASSWORD_HINT = `Optional. At least ${LINK_PASSWORD_MIN} characters; send it separately from the link.`;

/** Reads the optional expiry date field as the end of that day in the founder's time zone. */
function expiryFrom(data: FormData): { value: string | null } | { error: string } {
  const raw = String(data.get("expiresOn") ?? "");
  if (raw === "") return { value: null };
  const end = endOfLocalDay(raw);
  return end ? { value: end.toISOString() } : { error: "Pick a date" };
}

function ExpiryField({ defaultValue, error }: { defaultValue?: string; error?: string }) {
  return (
    <TextField
      label="Expires on"
      name="expiresOn"
      type="date"
      min={isoDate(new Date())}
      defaultValue={defaultValue}
      hint="Optional. The link stops working after this day."
      error={error}
    />
  );
}

// ---------- create ----------

export function NewLinkButton({
  slug,
  decks,
  investors,
  defaultDeckId,
  disabled,
  variant = "primary",
}: {
  slug: string;
  decks: DeckOption[];
  investors: InvestorOption[];
  defaultDeckId: string;
  disabled: boolean;
  variant?: "primary" | "secondary";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} disabled={disabled}>
        New tracked link
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="New tracked link">
        <CreateLinkForm
          slug={slug}
          decks={decks}
          investors={investors}
          defaultDeckId={defaultDeckId}
          onDone={() => setOpen(false)}
        />
      </Dialog>
    </>
  );
}

function CreateLinkForm({
  slug,
  decks,
  investors,
  defaultDeckId,
  onDone,
}: {
  slug: string;
  decks: DeckOption[];
  investors: InvestorOption[];
  defaultDeckId: string;
  onDone: () => void;
}) {
  const [recipientKind, setRecipientKind] = useState<"investor" | "label">(investors.length > 0 ? "investor" : "label");
  const [failure, setFailure] = useState<FormError>(null);
  const [created, setCreated] = useState<{ url: string; recipient: string } | null>(null);
  const [pending, start] = useTransition();
  const errors = failure?.fieldErrors ?? {};

  if (created) {
    return (
      <div className={s.form}>
        <Alert tone="ok" title="Link ready">
          Send this link to {created.recipient}. Each open and the time on every page show up here.
        </Alert>
        <div className={s.urlRow}>
          <TextField label="Link" name="createdUrl" value={created.url} readOnly onFocus={(e) => e.currentTarget.select()} />
          <CopyLinkButton url={created.url} variant="primary" />
        </div>
        <div className={s.formActions}>
          <Button variant="secondary" onClick={onDone}>
            Done
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const expiry = expiryFrom(data);
        if ("error" in expiry) {
          setFailure({ error: "Check the highlighted fields.", fieldErrors: { expiresAt: expiry.error } });
          return;
        }
        const investorId = String(data.get("raiseInvestorId") ?? "");
        const recipient =
          recipientKind === "investor"
            ? ({ kind: "investor", raiseInvestorId: investorId } as const)
            : ({ kind: "label", label: String(data.get("recipientLabel") ?? "") } as const);
        start(async () => {
          const result = await createDeckLinkAction(slug, {
            deckId: String(data.get("deckId") ?? ""),
            recipient,
            requireEmail: data.get("requireEmail") === "on",
            allowDownload: data.get("allowDownload") === "on",
            password: String(data.get("password") ?? ""),
            expiresAt: expiry.value,
          });
          if (!result.ok) {
            setFailure({ error: result.error, fieldErrors: result.fieldErrors ?? {} });
            return;
          }
          setFailure(null);
          setCreated({
            url: result.data.url,
            recipient:
              recipient.kind === "investor"
                ? (investors.find((i) => i.id === recipient.raiseInvestorId)?.name ?? "the investor")
                : recipient.label,
          });
        });
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}

      <SelectField
        label="Deck version"
        name="deckId"
        defaultValue={defaultDeckId}
        options={decks.map((d) => ({ value: d.id, label: `${versionLabel(d.version)} · ${d.label}` }))}
        error={errors.deckId}
      />

      <fieldset className={s.fieldset}>
        <legend>Who is it for?</legend>
        {investors.length > 0 ? (
          <div className={s.choice}>
            <label className={ui.check}>
              <input
                type="radio"
                name="recipientKind"
                checked={recipientKind === "investor"}
                onChange={() => setRecipientKind("investor")}
              />
              An investor on your pipeline
            </label>
            <label className={ui.check}>
              <input
                type="radio"
                name="recipientKind"
                checked={recipientKind === "label"}
                onChange={() => setRecipientKind("label")}
              />
              Someone else
            </label>
          </div>
        ) : null}
        {recipientKind === "investor" ? (
          <SelectField
            label="Investor"
            name="raiseInvestorId"
            options={investors.map((i) => ({ value: i.id, label: i.contactName ? `${i.name} · ${i.contactName}` : i.name }))}
            error={errors["recipient.raiseInvestorId"]}
          />
        ) : (
          <TextField
            label="Recipient"
            name="recipientLabel"
            maxLength={RECIPIENT_LABEL_MAX}
            placeholder="Jane Doe, Northfield Capital"
            hint={investors.length === 0 ? "Add investors to your pipeline to pick them here." : undefined}
            error={errors["recipient.label"]}
          />
        )}
      </fieldset>

      <fieldset className={s.fieldset}>
        <legend>Options</legend>
        <Checkbox name="requireEmail" label="Ask for the viewer’s email before showing the deck" defaultChecked />
        <Checkbox name="allowDownload" label="Allow downloading the PDF" />
      </fieldset>

      <div className={s.grid2}>
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          maxLength={LINK_PASSWORD_MAX}
          hint={PASSWORD_HINT}
          error={errors.password}
        />
        <ExpiryField error={errors.expiresAt} />
      </div>

      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Creating…" : "Create link"}
        </Button>
      </div>
    </form>
  );
}

// ---------- edit and revoke ----------

export function EditLinkButton({
  slug,
  link,
  disabled,
  variant = "ghost",
}: {
  slug: string;
  link: EditableLink;
  disabled: boolean;
  variant?: "ghost" | "secondary";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} disabled={disabled} aria-label={`Edit link for ${link.recipientLabel}`}>
        Edit
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Edit link">
        <EditLinkForm slug={slug} link={link} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function EditLinkForm({ slug, link, onDone }: { slug: string; link: EditableLink; onDone: () => void }) {
  const [failure, setFailure] = useState<FormError>(null);
  const [removePassword, setRemovePassword] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [pending, start] = useTransition();
  const errors = failure?.fieldErrors ?? {};

  const revoke = () =>
    start(async () => {
      const result = await revokeDeckLinkAction(slug, link.id);
      if (!result.ok) {
        setFailure({ error: result.error, fieldErrors: {} });
        return;
      }
      onDone();
    });

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const expiry = expiryFrom(data);
        if ("error" in expiry) {
          setFailure({ error: "Check the highlighted fields.", fieldErrors: { expiresAt: expiry.error } });
          return;
        }
        const newPassword = String(data.get("password") ?? "");
        const password = removePassword
          ? ({ mode: "remove" } as const)
          : newPassword !== ""
            ? ({ mode: "set", value: newPassword } as const)
            : ({ mode: "keep" } as const);
        start(async () => {
          const result = await updateDeckLinkAction(slug, {
            linkId: link.id,
            recipientLabel: String(data.get("recipientLabel") ?? ""),
            requireEmail: data.get("requireEmail") === "on",
            allowDownload: data.get("allowDownload") === "on",
            password,
            expiresAt: expiry.value,
          });
          if (!result.ok) {
            setFailure({ error: result.error, fieldErrors: result.fieldErrors ?? {} });
            return;
          }
          onDone();
        });
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}

      <TextField
        label="Recipient"
        name="recipientLabel"
        defaultValue={link.recipientLabel}
        maxLength={RECIPIENT_LABEL_MAX}
        required
        error={errors.recipientLabel}
      />

      <fieldset className={s.fieldset}>
        <legend>Options</legend>
        <Checkbox name="requireEmail" label="Ask for the viewer’s email before showing the deck" defaultChecked={link.requireEmail} />
        <Checkbox name="allowDownload" label="Allow downloading the PDF" defaultChecked={link.allowDownload} />
      </fieldset>

      <div className={s.grid2}>
        <div className={s.fieldset}>
          <TextField
            label={link.hasPassword ? "New password" : "Password"}
            name="password"
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            maxLength={LINK_PASSWORD_MAX}
            disabled={removePassword}
            hint={link.hasPassword ? "Leave blank to keep the current password." : PASSWORD_HINT}
            error={errors["password.value"]}
          />
          {link.hasPassword ? (
            <Checkbox label="Remove the password" checked={removePassword} onChange={(e) => setRemovePassword(e.currentTarget.checked)} />
          ) : null}
        </div>
        <ExpiryField defaultValue={link.expiresAt ? isoDate(link.expiresAt) : undefined} error={errors.expiresAt} />
      </div>

      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </div>

      <div className={s.danger}>
        {confirmRevoke ? (
          <>
            <Alert tone="warn" title="Revoke this link?">
              Anyone who has it loses access straight away. This can’t be undone; you can create a new link instead.
            </Alert>
            <div className={s.formActions}>
              <Button variant="secondary" onClick={() => setConfirmRevoke(false)} disabled={pending}>
                Keep link
              </Button>
              <Button variant="danger" onClick={revoke} disabled={pending} aria-busy={pending}>
                {pending ? "Revoking…" : "Revoke link"}
              </Button>
            </div>
          </>
        ) : (
          <div>
            <Button variant="danger" onClick={() => setConfirmRevoke(true)}>
              Revoke link
            </Button>
          </div>
        )}
      </div>
    </form>
  );
}
