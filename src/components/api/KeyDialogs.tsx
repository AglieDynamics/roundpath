"use client";

import { useState, useTransition, type FormEvent } from "react";
import { createApiKeyAction, revokeApiKeyAction } from "@/app/(app)/w/[slug]/settings/api/actions";
import settings from "@/components/settings/settings.module.css";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { FieldErrors } from "@/lib/action-result";
import { SecretReveal } from "./SecretReveal";
import s from "./api.module.css";

type Failure = { error: string; fieldErrors: FieldErrors } | null;

const ENV_OPTIONS = [
  { value: "live", label: "Live", description: "Reads and changes your workspace’s real data." },
  { value: "test", label: "Test", description: "Acts only on the sandbox and its sample data." },
] as const;

const ACCESS_OPTIONS = [
  { value: "read", label: "Read only", description: "GET requests: applications, thesis, deals, positions, updates." },
  { value: "write", label: "Read and write", description: "Every endpoint, including submitting applications and changing status." },
] as const;

function CreateKeyForm({
  slug,
  nameMax,
  sandboxReady,
  onCreated,
  onCancel,
}: {
  slug: string;
  nameMax: number;
  sandboxReady: boolean;
  onCreated: (key: string) => void;
  onCancel: () => void;
}) {
  const [failure, setFailure] = useState<Failure>(null);
  const [pending, start] = useTransition();
  const errors = failure?.fieldErrors ?? {};

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const input = {
      name: String(data.get("name") ?? ""),
      env: data.get("env") === "test" ? ("test" as const) : ("live" as const),
      canWrite: data.get("access") === "write",
    };
    start(async () => {
      const result = await createApiKeyAction(slug, input);
      if (result.ok) onCreated(result.data.key);
      else setFailure({ error: result.error, fieldErrors: result.fieldErrors ?? {} });
    });
  };

  return (
    <form className={settings.formStack} onSubmit={submit} noValidate>
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <TextField
        label="Name"
        name="name"
        required
        maxLength={nameMax}
        autoComplete="off"
        placeholder="CRM sync"
        hint="Only your team sees this. Name it after the app that will use it."
        error={errors.name}
      />
      <fieldset className={settings.roles}>
        <legend>Environment</legend>
        {ENV_OPTIONS.map((option) => {
          const disabled = option.value === "test" && !sandboxReady;
          return (
            <label key={option.value} className={settings.roleOption}>
              <input type="radio" name="env" value={option.value} defaultChecked={option.value === "live"} disabled={disabled} />
              <b>{option.label}</b>
              <span>{disabled ? "Create the sandbox below first: test keys act only on it." : option.description}</span>
            </label>
          );
        })}
        {errors.env ? <span className={s.copyFailed}>{errors.env}</span> : null}
      </fieldset>
      <fieldset className={settings.roles}>
        <legend>Access</legend>
        {ACCESS_OPTIONS.map((option) => (
          <label key={option.value} className={settings.roleOption}>
            <input type="radio" name="access" value={option.value} defaultChecked={option.value === "read"} />
            <b>{option.label}</b>
            <span>{option.description}</span>
          </label>
        ))}
      </fieldset>
      <div className={settings.dialogActions}>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Creating…" : "Create key"}
        </Button>
      </div>
    </form>
  );
}

/** Owner control: creates a key and shows it once. */
export function CreateKeyButton({
  slug,
  disabled,
  nameMax,
  sandboxReady,
}: {
  slug: string;
  disabled: boolean;
  nameMax: number;
  sandboxReady: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const close = () => {
    setOpen(false);
    setCreated(null);
  };
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={disabled}>
        Create API key
      </Button>
      <Dialog open={open} onClose={close} title={created ? "Your new API key" : "Create an API key"}>
        {created ? (
          <SecretReveal
            label="API key"
            value={created}
            note="RoundPath keeps only a hash of it. If it’s lost, revoke it and create a new key."
            onDone={close}
          />
        ) : (
          <CreateKeyForm slug={slug} nameMax={nameMax} sandboxReady={sandboxReady} onCreated={setCreated} onCancel={close} />
        )}
      </Dialog>
    </>
  );
}

/** Owner control on a key row: revoke after a confirmation. */
export function RevokeKeyButton({ slug, keyId, name, prefix }: { slug: string; keyId: string; name: string; prefix: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => {
    setOpen(false);
    setError(null);
  };
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)} aria-label={`Revoke ${name}`}>
        Revoke
      </Button>
      <Dialog open={open} onClose={close} title={`Revoke ${name}?`}>
        <div className={settings.formStack}>
          <p>
            Calls made with <span className={s.mono}>{prefix}…</span> fail from now on. Apps using it stop working until they
            get a new key. This can’t be undone.
          </p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className={settings.dialogActions}>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              aria-busy={pending}
              onClick={() =>
                start(async () => {
                  const result = await revokeApiKeyAction(slug, keyId);
                  if (result.ok) close();
                  else setError(result.error);
                })
              }
            >
              {pending ? "Revoking…" : "Revoke key"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
