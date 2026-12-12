"use client";

import { useState, useTransition } from "react";
import { identifyDeckViewerAction, unlockDeckLinkAction } from "@/app/d/[slug]/actions";
import { Button } from "@/components/ui/Button";
import { Checkbox, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import s from "./viewer.module.css";

type Failure = Extract<ActionResult, { ok: false }>;

/** Password gate. On success the action sets the link's access cookie and the page re-renders. */
export function PasswordGate({ slug }: { slug: string }) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [show, setShow] = useState(false);
  const [pending, start] = useTransition();

  return (
    <>
      <h1>Enter the password</h1>
      <p>This deck is password protected. The sender gave you the password with the link.</p>
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          const password = String(new FormData(e.currentTarget).get("password") ?? "");
          start(async () => {
            const result = await unlockDeckLinkAction(slug, { password });
            setFailure(result.ok ? null : result);
          });
        }}
      >
        {failure && !failure.fieldErrors?.password ? <Alert tone="error">{failure.error}</Alert> : null}
        <TextField
          label="Password"
          name="password"
          type={show ? "text" : "password"}
          autoComplete="current-password"
          spellCheck={false}
          required
          maxLength={128}
          error={failure?.fieldErrors?.password}
        />
        <Checkbox label="Show password" checked={show} onChange={(e) => setShow(e.currentTarget.checked)} />
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Checking…" : "Unlock deck"}
        </Button>
      </form>
    </>
  );
}

/** Email gate, shown when the link requires the viewer to say who they are. */
export function EmailGate({ slug, company }: { slug: string; company: string }) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, start] = useTransition();

  return (
    <>
      <h1>Enter your email to view the deck</h1>
      <p>
        {company} will see your email, when you opened the deck and how long you spent on each page.
      </p>
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          const email = String(new FormData(e.currentTarget).get("email") ?? "");
          start(async () => {
            const result = await identifyDeckViewerAction(slug, { email });
            setFailure(result.ok ? null : result);
          });
        }}
      >
        {failure && !failure.fieldErrors?.email ? <Alert tone="error">{failure.error}</Alert> : null}
        <TextField
          label="Work email"
          name="email"
          type="email"
          autoComplete="email"
          spellCheck={false}
          placeholder="name@fund.com"
          required
          maxLength={254}
          error={failure?.fieldErrors?.email}
        />
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Opening…" : "View deck"}
        </Button>
      </form>
    </>
  );
}
