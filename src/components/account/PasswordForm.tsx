"use client";

import { useState, useTransition } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Checkbox, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { authClient } from "@/lib/auth-client";
import s from "./account.module.css";
import { callAuth } from "./auth-call";

/** Matches the server: Better Auth is configured with a 10-character minimum. */
const schema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: z.string().min(10, "Use at least 10 characters").max(128, "Use 128 characters or fewer"),
    confirmPassword: z.string(),
    signOutOthers: z.boolean(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: "The passwords don’t match" });

type FieldErrors = Partial<Record<"currentPassword" | "newPassword" | "confirmPassword", string>>;

export function PasswordForm() {
  const [errors, setErrors] = useState<FieldErrors>({});
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const parsed = schema.safeParse({
          currentPassword: String(data.get("currentPassword") ?? ""),
          newPassword: String(data.get("newPassword") ?? ""),
          confirmPassword: String(data.get("confirmPassword") ?? ""),
          signOutOthers: data.get("signOutOthers") === "on",
        });
        setResult(null);
        if (!parsed.success) {
          const flat = z.flattenError(parsed.error).fieldErrors;
          setErrors({
            currentPassword: flat.currentPassword?.[0],
            newPassword: flat.newPassword?.[0],
            confirmPassword: flat.confirmPassword?.[0],
          });
          return;
        }
        setErrors({});
        const { currentPassword, newPassword, signOutOthers } = parsed.data;
        start(async () => {
          const changed = await callAuth(() =>
            authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: signOutOthers }),
          );
          if (!changed.ok) {
            setResult({ ok: false, text: changed.error });
            return;
          }
          form.reset();
          setResult({
            ok: true,
            text: signOutOthers ? "Password changed. Your other devices are signed out." : "Password changed.",
          });
        });
      }}
    >
      {result ? <Alert tone={result.ok ? "ok" : "error"}>{result.text}</Alert> : null}
      <div className={`${s.form} ${s.narrow}`}>
        <TextField
          label="Current password"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
          error={errors.currentPassword}
        />
        <TextField
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          hint="At least 10 characters."
          error={errors.newPassword}
        />
        <TextField
          label="Repeat new password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          error={errors.confirmPassword}
        />
      </div>
      <Checkbox label="Sign out of my other devices" name="signOutOthers" defaultChecked />
      <div>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Changing password…" : "Change password"}
        </Button>
      </div>
    </form>
  );
}
