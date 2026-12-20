"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { authClient } from "@/lib/auth-client";
import s from "./account.module.css";
import { callAuth } from "./auth-call";

const nameSchema = z.string().trim().min(1, "Add your name").max(120, "Use 120 characters or fewer");

export function ProfileForm({ name }: { name: string }) {
  const router = useRouter();
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = nameSchema.safeParse(new FormData(e.currentTarget).get("name") ?? "");
        setResult(null);
        if (!parsed.success) {
          setFieldError(parsed.error.issues[0]?.message);
          return;
        }
        setFieldError(undefined);
        start(async () => {
          const saved = await callAuth(() => authClient.updateUser({ name: parsed.data }));
          setResult(saved.ok ? { ok: true, text: "Name saved." } : { ok: false, text: saved.error });
          if (saved.ok) router.refresh();
        });
      }}
    >
      {result ? <Alert tone={result.ok ? "ok" : "error"}>{result.text}</Alert> : null}
      <TextField
        label="Your name"
        name="name"
        className={s.narrow}
        defaultValue={name}
        autoComplete="name"
        required
        maxLength={120}
        error={fieldError}
        hint="Shown to people in your workspaces and on invites you send."
      />
      <div>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save name"}
        </Button>
      </div>
    </form>
  );
}
