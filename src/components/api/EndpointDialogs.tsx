"use client";

import { useState, useTransition, type FormEvent } from "react";
import {
  createEndpointAction,
  deleteEndpointAction,
  resendDeliveryAction,
  rotateEndpointSecretAction,
  setEndpointActiveAction,
  type WebhookEnv,
} from "@/app/(app)/w/[slug]/settings/webhooks/actions";
import settings from "@/components/settings/settings.module.css";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { FieldErrors } from "@/lib/action-result";
import { ENDPOINT_URL_MAX } from "@/lib/webhooks/endpoint-input";
import { WEBHOOK_EVENTS, WEBHOOK_EVENT_DESCRIPTION, isWebhookEvent } from "@/lib/webhooks/events";
import { SecretReveal } from "./SecretReveal";
import s from "./api.module.css";
import w from "./webhooks.module.css";

type Target = { slug: string; env: WebhookEnv };
type Failure = { error: string; fieldErrors: FieldErrors } | null;

const SECRET_NOTE = "It’s stored encrypted and only used to sign deliveries. If it’s lost, rotate the secret.";

function AddEndpointForm({ slug, env, onCreated, onCancel }: Target & { onCreated: (secret: string) => void; onCancel: () => void }) {
  const [failure, setFailure] = useState<Failure>(null);
  const [pending, start] = useTransition();
  const errors = failure?.fieldErrors ?? {};

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const input = {
      url: String(data.get("url") ?? ""),
      events: data.getAll("events").map(String).filter(isWebhookEvent),
    };
    start(async () => {
      const result = await createEndpointAction(slug, env, input);
      if (result.ok) onCreated(result.data.secret);
      else setFailure({ error: result.error, fieldErrors: result.fieldErrors ?? {} });
    });
  };

  return (
    <form className={settings.formStack} onSubmit={submit} noValidate>
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <TextField
        label="Endpoint URL"
        name="url"
        type="url"
        inputMode="url"
        required
        maxLength={ENDPOINT_URL_MAX}
        autoComplete="off"
        spellCheck={false}
        placeholder="https://hooks.example.com/roundpath"
        hint="An https address on the public internet. Each event is POSTed here as JSON."
        error={errors.url}
      />
      <fieldset className={w.events} aria-describedby={errors.events ? "events-error" : undefined}>
        <legend>Events to send</legend>
        {WEBHOOK_EVENTS.map((event) => (
          <label key={event} className={w.event}>
            <input type="checkbox" name="events" value={event} defaultChecked />
            <b>{event}</b>
            <span>{WEBHOOK_EVENT_DESCRIPTION[event]}</span>
          </label>
        ))}
        {errors.events ? (
          <span id="events-error" className={w.fieldError}>
            {errors.events}
          </span>
        ) : null}
      </fieldset>
      <div className={settings.dialogActions}>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Adding…" : "Add endpoint"}
        </Button>
      </div>
    </form>
  );
}

/** Owner control: adds an endpoint and shows its signing secret once. */
export function AddEndpointButton({ slug, env, disabled }: Target & { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const close = () => {
    setOpen(false);
    setSecret(null);
  };
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={disabled}>
        Add endpoint
      </Button>
      <Dialog open={open} onClose={close} title={secret ? "Your signing secret" : env === "test" ? "Add a sandbox endpoint" : "Add an endpoint"}>
        {secret ? (
          <SecretReveal label="Signing secret" value={secret} note={SECRET_NOTE} onDone={close} />
        ) : (
          <AddEndpointForm slug={slug} env={env} onCreated={setSecret} onCancel={close} />
        )}
      </Dialog>
    </>
  );
}

type Endpoint = { id: string; url: string; active: boolean };

function RotateConfirm({
  slug,
  env,
  endpoint,
  onRotated,
  onClose,
}: Target & { endpoint: Endpoint; onRotated: (secret: string) => void; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className={settings.formStack}>
      <p>
        Deliveries to <span className={s.mono}>{endpoint.url}</span> are signed with a new secret from now on. Update your
        receiver straight after, or it will reject them until you do.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className={settings.dialogActions}>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={pending}
          aria-busy={pending}
          onClick={() =>
            start(async () => {
              const result = await rotateEndpointSecretAction(slug, env, endpoint.id);
              if (result.ok) onRotated(result.data.secret);
              else setError(result.error);
            })
          }
        >
          {pending ? "Rotating…" : "Rotate secret"}
        </Button>
      </div>
    </div>
  );
}

function DeleteConfirm({ slug, env, endpoint, onClose }: Target & { endpoint: Endpoint; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className={settings.formStack}>
      <p>
        No more events go to <span className={s.mono}>{endpoint.url}</span>, and its delivery history is deleted. This can’t be
        undone. To pause it instead, turn it off.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className={settings.dialogActions}>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={pending}
          aria-busy={pending}
          onClick={() =>
            start(async () => {
              const result = await deleteEndpointAction(slug, env, endpoint.id);
              if (result.ok) onClose();
              else setError(result.error);
            })
          }
        >
          {pending ? "Deleting…" : "Delete endpoint"}
        </Button>
      </div>
    </div>
  );
}

/** Owner controls on an endpoint row: rotate the secret, turn off or on, delete. */
export function EndpointActions({ slug, env, endpoint }: Target & { endpoint: Endpoint }) {
  const [open, setOpen] = useState<"rotate" | "delete" | null>(null);
  const [rotated, setRotated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => {
    setOpen(null);
    setRotated(null);
  };
  return (
    <div className={s.rowActions}>
      <Button variant="secondary" onClick={() => setOpen("rotate")} aria-label={`Rotate the secret for ${endpoint.url}`}>
        Rotate secret
      </Button>
      <Button
        variant="secondary"
        disabled={pending}
        aria-busy={pending}
        aria-label={`${endpoint.active ? "Turn off" : "Turn on"} ${endpoint.url}`}
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await setEndpointActiveAction(slug, env, endpoint.id, !endpoint.active);
            if (!result.ok) setError(result.error);
          })
        }
      >
        {endpoint.active ? "Turn off" : "Turn on"}
      </Button>
      <Button variant="danger" onClick={() => setOpen("delete")} aria-label={`Delete ${endpoint.url}`}>
        Delete
      </Button>
      {error ? (
        <span className={w.rowError} role="alert">
          {error}
        </span>
      ) : null}
      <Dialog open={open === "rotate"} onClose={close} title={rotated ? "Your new signing secret" : "Rotate the signing secret?"}>
        {rotated ? (
          <SecretReveal label="New signing secret" value={rotated} note={SECRET_NOTE} onDone={close} />
        ) : (
          <RotateConfirm slug={slug} env={env} endpoint={endpoint} onRotated={setRotated} onClose={close} />
        )}
      </Dialog>
      <Dialog open={open === "delete"} onClose={close} title="Delete this endpoint?">
        <DeleteConfirm slug={slug} env={env} endpoint={endpoint} onClose={close} />
      </Dialog>
    </div>
  );
}

/** Owner control on a delivery row: send the same event again as a new delivery. */
export function ResendButton({ slug, env, deliveryId, event }: Target & { deliveryId: string; event: string }) {
  const [state, setState] = useState<{ kind: "idle" } | { kind: "sent" } | { kind: "error"; message: string }>({ kind: "idle" });
  const [pending, start] = useTransition();
  return (
    <div className={s.rowActions}>
      <Button
        variant="secondary"
        disabled={pending}
        aria-busy={pending}
        aria-label={`Resend ${event}`}
        onClick={() =>
          start(async () => {
            const result = await resendDeliveryAction(slug, env, deliveryId);
            setState(result.ok ? { kind: "sent" } : { kind: "error", message: result.error });
          })
        }
      >
        {pending ? "Resending…" : "Resend"}
      </Button>
      <span role="status" className={state.kind === "error" ? w.rowError : s.meta}>
        {state.kind === "sent" ? "Queued as a new delivery" : state.kind === "error" ? state.message : ""}
      </span>
    </div>
  );
}
