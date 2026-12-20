"use client";

import { useState, useTransition } from "react";
import { createGrantAction, updateGrantAction } from "@/app/(app)/w/[slug]/raise/data-room/actions";
import { CopyLinkButton } from "@/components/raise/decks/CopyLinkButton";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Checkbox, SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import type { FieldErrors } from "@/lib/action-result";
import { isoDate } from "@/lib/format";
import { normalizeEmail } from "@/lib/raise/data-room-rules";
import { endOfLocalDay } from "@/lib/raise/decks-rules";
import s from "./data-room.module.css";

export type FolderOption = { id: string; name: string };
export type InvestorOption = { id: string; name: string; contactName: string | null; contactEmail: string | null };
export type EditableGrant = {
  id: string;
  recipient: string;
  recipientEmail: string;
  folderIds: string[];
  allowDownload: boolean;
  expiresAt: Date | null;
};

type FormError = { error: string; fieldErrors: FieldErrors } | null;

const DOWNLOAD_HINT =
  "PDFs and images always open in the browser with a watermark. Excel, Word, PowerPoint and CSV files can only be read when downloads are on.";

/** Reads the optional expiry date as the end of that day in the founder's time zone. */
function expiryFrom(data: FormData): { value: string | null } | { error: string } {
  const raw = String(data.get("expiresOn") ?? "");
  if (raw === "") return { value: null };
  const end = endOfLocalDay(raw);
  return end ? { value: end.toISOString() } : { error: "Pick a date" };
}

function ExpiryField({ defaultValue, error }: { defaultValue?: string; error?: string }) {
  return (
    <TextField
      label="Access ends on"
      name="expiresOn"
      type="date"
      min={isoDate(new Date())}
      defaultValue={defaultValue}
      hint="Optional. Access stops after this day."
      error={error}
    />
  );
}

function FolderChecks({ folders, selected, error }: { folders: FolderOption[]; selected: string[]; error?: string }) {
  return (
    <fieldset className={s.fieldset} aria-describedby={error ? "folderIds-error" : undefined}>
      <legend>Folders they can open</legend>
      <div className={s.checks}>
        {folders.map((folder) => (
          <Checkbox key={folder.id} name="folderIds" value={folder.id} label={folder.name} defaultChecked={selected.includes(folder.id)} />
        ))}
      </div>
      {error ? (
        <span id="folderIds-error" className={s.fieldError}>
          {error}
        </span>
      ) : null}
    </fieldset>
  );
}

function readFolders(data: FormData): string[] {
  return data.getAll("folderIds").map(String);
}

// ---------- share ----------

export function ShareAccessButton({
  slug,
  folders,
  investors,
  disabled,
}: {
  slug: string;
  folders: FolderOption[];
  investors: InvestorOption[];
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={disabled || folders.length === 0}>
        Share access
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Share the data room">
        <ShareForm slug={slug} folders={folders} investors={investors} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function ShareForm({
  slug,
  folders,
  investors,
  onDone,
}: {
  slug: string;
  folders: FolderOption[];
  investors: InvestorOption[];
  onDone: () => void;
}) {
  const first = investors[0];
  const [kind, setKind] = useState<"investor" | "email">(first ? "investor" : "email");
  const [investorId, setInvestorId] = useState(first?.id ?? "");
  const [email, setEmail] = useState(first?.contactEmail ?? "");
  const [emailTouched, setEmailTouched] = useState(false);
  const [failure, setFailure] = useState<FormError>(null);
  const [shared, setShared] = useState<{ url: string; email: string; emailed: boolean } | null>(null);
  const [pending, start] = useTransition();
  const errors = failure?.fieldErrors ?? {};

  if (shared) {
    return (
      <div className={s.form}>
        <Alert tone="ok" title="Access shared">
          {shared.emailed
            ? `We emailed the link to ${shared.email}. They confirm their email with a one-time code, and you’ll see each file they open.`
            : `Send this link to ${shared.email}. They confirm their email with a one-time code, and you’ll see each file they open.`}
        </Alert>
        <div className={s.urlRow}>
          <TextField label="Data room link" name="sharedUrl" value={shared.url} readOnly onFocus={(e) => e.currentTarget.select()} />
          <CopyLinkButton url={shared.url} variant={shared.emailed ? "secondary" : "primary"} />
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
        const sendInvite = data.get("sendInvite") === "on";
        start(async () => {
          const result = await createGrantAction(slug, {
            raiseInvestorId: kind === "investor" ? investorId : null,
            email,
            folderIds: readFolders(data),
            allowDownload: data.get("allowDownload") === "on",
            expiresAt: expiry.value,
            sendInvite,
          });
          if (!result.ok) {
            setFailure({ error: result.error, fieldErrors: result.fieldErrors ?? {} });
            return;
          }
          setFailure(null);
          setShared({ url: result.data.url, email: normalizeEmail(email), emailed: sendInvite });
        });
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}

      <fieldset className={s.fieldset}>
        <legend>Who gets access?</legend>
        {investors.length > 0 ? (
          <div className={s.choice}>
            <label className={ui.check}>
              <input type="radio" name="recipientKind" checked={kind === "investor"} onChange={() => setKind("investor")} />
              An investor on your pipeline
            </label>
            <label className={ui.check}>
              <input type="radio" name="recipientKind" checked={kind === "email"} onChange={() => setKind("email")} />
              Someone else
            </label>
          </div>
        ) : null}
        {kind === "investor" ? (
          <SelectField
            label="Investor"
            name="raiseInvestorId"
            value={investorId}
            options={investors.map((i) => ({ value: i.id, label: i.contactName ? `${i.name} · ${i.contactName}` : i.name }))}
            error={errors.raiseInvestorId}
            onChange={(e) => {
              const next = e.currentTarget.value;
              setInvestorId(next);
              if (!emailTouched) setEmail(investors.find((i) => i.id === next)?.contactEmail ?? "");
            }}
          />
        ) : null}
        <TextField
          label={kind === "investor" ? "Their email" : "Email"}
          name="email"
          type="email"
          autoComplete="off"
          spellCheck={false}
          required
          maxLength={254}
          placeholder="name@fund.com"
          value={email}
          hint="They prove it’s theirs with a one-time code before seeing any file."
          error={errors.email}
          onChange={(e) => {
            setEmailTouched(true);
            setEmail(e.currentTarget.value);
          }}
        />
      </fieldset>

      <FolderChecks folders={folders} selected={[]} error={errors.folderIds} />

      <fieldset className={s.fieldset}>
        <legend>Options</legend>
        <Checkbox name="allowDownload" label="Allow downloads" />
        <p className={s.small}>{DOWNLOAD_HINT}</p>
      </fieldset>

      <ExpiryField error={errors.expiresAt} />

      <Checkbox name="sendInvite" label="Email them the link now" defaultChecked />

      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Sharing…" : "Share access"}
        </Button>
      </div>
    </form>
  );
}

// ---------- edit ----------

export function EditGrantButton({
  slug,
  grant,
  folders,
  disabled,
  variant = "ghost",
}: {
  slug: string;
  grant: EditableGrant;
  folders: FolderOption[];
  disabled: boolean;
  variant?: "ghost" | "secondary";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} disabled={disabled} aria-label={`Change access for ${grant.recipient}`}>
        Change access
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Access for ${grant.recipient}`}>
        <EditForm slug={slug} grant={grant} folders={folders} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function EditForm({
  slug,
  grant,
  folders,
  onDone,
}: {
  slug: string;
  grant: EditableGrant;
  folders: FolderOption[];
  onDone: () => void;
}) {
  const [failure, setFailure] = useState<FormError>(null);
  const [pending, start] = useTransition();
  const errors = failure?.fieldErrors ?? {};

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
        start(async () => {
          const result = await updateGrantAction(slug, {
            grantId: grant.id,
            email: String(data.get("email") ?? ""),
            folderIds: readFolders(data),
            allowDownload: data.get("allowDownload") === "on",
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
        label="Email"
        name="email"
        type="email"
        autoComplete="off"
        spellCheck={false}
        required
        maxLength={254}
        defaultValue={grant.recipientEmail}
        hint="Changing it signs the old address out straight away and emails the link to the new one."
        error={errors.email}
      />
      <FolderChecks folders={folders} selected={grant.folderIds} error={errors.folderIds} />
      <fieldset className={s.fieldset}>
        <legend>Options</legend>
        <Checkbox name="allowDownload" label="Allow downloads" defaultChecked={grant.allowDownload} />
        <p className={s.small}>{DOWNLOAD_HINT}</p>
      </fieldset>
      <ExpiryField defaultValue={grant.expiresAt ? isoDate(grant.expiresAt) : undefined} error={errors.expiresAt} />
      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
