"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { toDataURL } from "qrcode";
import { useState, useTransition, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Pill } from "@/components/ui/Layout";
import { Alert } from "@/components/ui/States";
import { authClient } from "@/lib/auth-client";
import s from "./account.module.css";
import { callAuth } from "./auth-call";
import { CopyButton } from "./CopyButton";

type Step =
  | { kind: "idle"; notice: string | null }
  | { kind: "password"; purpose: "enable" | "disable" }
  | { kind: "scan"; qr: string; secret: string; backupCodes: string[] }
  | { kind: "codes"; backupCodes: string[] };

const passwordSchema = z.string().min(1, "Enter your password");
const codeSchema = z
  .string()
  .transform((v) => v.replace(/\s/g, ""))
  .pipe(z.string().regex(/^\d{6}$/, "Enter the 6-digit code from your app"));

/** The setup key from an otpauth:// URI, in groups of four for reading aloud or typing. */
function setupKey(totpURI: string): string {
  const secret = new URL(totpURI).searchParams.get("secret") ?? "";
  return secret.match(/.{1,4}/g)?.join(" ") ?? secret;
}

function PasswordStep({
  purpose,
  onCancel,
  onEnabled,
  onDisabled,
}: {
  purpose: "enable" | "disable";
  onCancel: () => void;
  onEnabled: (setup: { qr: string; secret: string; backupCodes: string[] }) => void;
  onDisabled: () => void;
}) {
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = passwordSchema.safeParse(new FormData(e.currentTarget).get("password") ?? "");
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message);
      return;
    }
    setFieldError(undefined);
    setError(null);
    const password = parsed.data;
    start(async () => {
      if (purpose === "disable") {
        const result = await callAuth(() => authClient.twoFactor.disable({ password }));
        if (result.ok) onDisabled();
        else setError(result.error);
        return;
      }
      const result = await callAuth(() => authClient.twoFactor.enable({ password }));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.data.method !== "totp") {
        setError("Two-factor sign-in needs an authenticator app, which isn’t available right now.");
        return;
      }
      try {
        // Dark modules on white, as authenticator apps expect, in both themes.
        const qr = await toDataURL(result.data.totpURI, { width: 352, margin: 1, color: { dark: "#0f172a", light: "#ffffff" } });
        onEnabled({ qr, secret: setupKey(result.data.totpURI), backupCodes: result.data.backupCodes });
      } catch {
        setError("We couldn’t draw the QR code. Try again.");
      }
    });
  };

  return (
    <form className={s.form} onSubmit={submit}>
      <p className={s.muted}>
        {purpose === "enable"
          ? "Confirm it’s you to start setting up two-factor sign-in."
          : "Confirm it’s you. Afterwards you’ll sign in with just your password."}
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <TextField
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        className={s.narrow}
        required
        error={fieldError}
      />
      <div className={s.actions}>
        <Button type="submit" variant={purpose === "disable" ? "danger" : "primary"} disabled={pending} aria-busy={pending}>
          {pending ? "Checking…" : purpose === "enable" ? "Continue" : "Turn off two-factor sign-in"}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ScanStep({
  qr,
  secret,
  onCancel,
  onVerified,
}: {
  qr: string;
  secret: string;
  onCancel: () => void;
  onVerified: () => void;
}) {
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = codeSchema.safeParse(new FormData(e.currentTarget).get("code") ?? "");
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message);
      return;
    }
    setFieldError(undefined);
    setError(null);
    const code = parsed.data;
    start(async () => {
      const result = await callAuth(() => authClient.twoFactor.verifyTotp({ code }));
      if (result.ok) onVerified();
      else setError(result.error);
    });
  };

  return (
    <ol className={s.steps}>
      <li>
        <div className={s.stepBody}>
          <h3>Scan this code with your authenticator app</h3>
          <p className={s.muted}>Use any app that supports time-based codes, such as 1Password, Google Authenticator or Authy.</p>
          <div className={s.scan}>
            <div className={s.qr}>
              <Image src={qr} alt="QR code to add RoundPath to your authenticator app" width={176} height={176} unoptimized />
            </div>
            <div className={s.secretBox}>
              <p className={s.muted}>Can’t scan it? Enter this setup key instead:</p>
              <p className={s.secret}>{secret}</p>
              <CopyButton text={secret.replace(/\s/g, "")} label="Copy setup key" />
            </div>
          </div>
        </div>
      </li>
      <li>
        <form className={s.stepBody} onSubmit={submit}>
          <h3>Enter the 6-digit code it shows</h3>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <TextField
            label="Code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            className={s.narrow}
            required
            error={fieldError}
          />
          <div className={s.actions}>
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {pending ? "Checking…" : "Turn on two-factor sign-in"}
            </Button>
            <Button variant="secondary" onClick={onCancel} disabled={pending}>
              Cancel
            </Button>
          </div>
        </form>
      </li>
    </ol>
  );
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div className={s.form}>
      <Alert tone="ok" title="Two-factor sign-in is on">
        Save these backup codes somewhere safe, like your password manager. Each one signs you in once if you lose your
        phone. This is the only time we show them.
      </Alert>
      <ul className={s.codes} aria-label="Backup codes">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className={s.actions}>
        <CopyButton text={codes.join("\n")} label="Copy codes" />
        <Button onClick={onDone}>I’ve saved them</Button>
      </div>
    </div>
  );
}

/** Turns TOTP two-factor sign-in on (password, QR, verify, backup codes) or off (password). */
export function TwoFactorSettings({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: "idle", notice: null });
  const idle = (notice: string | null = null) => setStep({ kind: "idle", notice });

  if (step.kind === "password") {
    return (
      <PasswordStep
        purpose={step.purpose}
        onCancel={() => idle()}
        onEnabled={(setup) => setStep({ kind: "scan", ...setup })}
        onDisabled={() => {
          router.refresh();
          idle("Two-factor sign-in is off.");
        }}
      />
    );
  }
  if (step.kind === "scan") {
    return (
      <ScanStep
        qr={step.qr}
        secret={step.secret}
        onCancel={() => idle()}
        onVerified={() => {
          router.refresh();
          setStep({ kind: "codes", backupCodes: step.backupCodes });
        }}
      />
    );
  }
  if (step.kind === "codes") return <BackupCodes codes={step.backupCodes} onDone={() => idle()} />;

  return (
    <div className={s.form}>
      {step.notice ? <Alert tone="ok">{step.notice}</Alert> : null}
      <p className={s.state}>
        Status <Pill tone={enabled ? "ok" : "neutral"}>{enabled ? "On" : "Off"}</Pill>
      </p>
      <p className={s.muted}>
        {enabled
          ? "Each time you sign in, you also enter a 6-digit code from your authenticator app."
          : "Add a second step when you sign in: a 6-digit code from an authenticator app on your phone. Someone who learns your password still can’t get in."}
      </p>
      <div>
        {enabled ? (
          <Button variant="danger" onClick={() => setStep({ kind: "password", purpose: "disable" })}>
            Turn off two-factor sign-in
          </Button>
        ) : (
          <Button onClick={() => setStep({ kind: "password", purpose: "enable" })}>Set up two-factor sign-in</Button>
        )}
      </div>
    </div>
  );
}
