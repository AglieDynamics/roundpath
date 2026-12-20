"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { authClient } from "@/lib/auth-client";
import s from "./auth.module.css";
import { safeNext } from "./safe-next";
import { SocialSignIn } from "./SocialSignIn";
import { socialSignInError, type SocialProvider } from "./social-sign-in";

type AuthError = { code?: string; message?: string } | null | undefined;

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password don’t match. Check both and try again.",
  EMAIL_NOT_VERIFIED: "Confirm your email first. We’ve sent you a new link.",
  USER_ALREADY_EXISTS: "An account with this email already exists. Sign in instead.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "An account with this email already exists. Sign in instead.",
  PASSWORD_TOO_SHORT: "Use at least 10 characters for your password.",
  INVALID_TOKEN: "This link has expired or was already used. Ask for a new one.",
  INVALID_CODE: "That code isn’t right. Check your authenticator app and try again.",
  INVALID_BACKUP_CODE: "That backup code isn’t valid or has already been used.",
};

function messageFor(error: AuthError): string {
  if (!error) return "Something went wrong. Try again.";
  return (error.code && MESSAGES[error.code]) || error.message || "Something went wrong. Try again.";
}

function Shell({ title, lead, children, foot }: { title: string; lead?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <>
      <section className={s.card} aria-labelledby="auth-title">
        <h1 id="auth-title">{title}</h1>
        {lead ? <p>{lead}</p> : null}
        {children}
      </section>
      {foot ? <p className={s.foot}>{foot}</p> : null}
    </>
  );
}

function useSubmit(initialError: string | null = null) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const run = (fn: (form: FormData) => Promise<void>) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      await fn(form);
    } catch {
      setError("We couldn’t reach RoundPath. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  };
  return { pending, error, setError, run };
}

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** `providers`: the social sign-in providers configured on the server. */
export function SignInForm({ providers }: { providers: readonly SocialProvider[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  // A social sign-in that failed comes back here with `?error=<code>`.
  const { pending, error, setError, run } = useSubmit(socialSignInError(params.get("error")));
  return (
    <Shell
      title="Sign in"
      foot={
        <>
          New to RoundPath?{" "}
          <Link className={s.link} href={`/sign-up?next=${encodeURIComponent(next)}`}>
            Create an account
          </Link>
        </>
      }
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <SocialSignIn providers={providers} next={next} returnTo="/sign-in" onError={setError} />
      <form
        className={s.form}
        onSubmit={run(async (form) => {
          const { data, error: e } = await authClient.signIn.email({
            email: field(form, "email"),
            password: String(form.get("password") ?? ""),
            callbackURL: next,
          });
          if (e) return setError(messageFor(e));
          if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
            router.push(`/two-factor?next=${encodeURIComponent(next)}`);
            return;
          }
          router.push(next);
          router.refresh();
        })}
      >
        <TextField label="Email" name="email" type="email" autoComplete="email" required />
        <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
        <div className={s.row}>
          <span />
          <Link className={s.link} href="/forgot-password">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </Shell>
  );
}

/** `providers`: the social sign-in providers configured on the server. */
export function SignUpForm({ providers }: { providers: readonly SocialProvider[] }) {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { pending, error, setError, run } = useSubmit(socialSignInError(params.get("error")));
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (sentTo) {
    return (
      <Shell title="Check your email" lead={<>We sent a confirmation link to <b>{sentTo}</b>. Open it to finish creating your account.</>}>
        <Alert>The link works for 24 hours. No email? Check spam, or sign in to get a new link.</Alert>
      </Shell>
    );
  }

  return (
    <Shell
      title="Create your account"
      lead="Founders and investors both start here. You’ll set up your workspace next."
      foot={
        <>
          Already have an account?{" "}
          <Link className={s.link} href={`/sign-in?next=${encodeURIComponent(next)}`}>
            Sign in
          </Link>
        </>
      }
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <SocialSignIn providers={providers} next={next} returnTo="/sign-up" onError={setError} />
      <form
        className={s.form}
        onSubmit={run(async (form) => {
          const email = field(form, "email");
          const { error: e } = await authClient.signUp.email({
            name: field(form, "name"),
            email,
            password: String(form.get("password") ?? ""),
            callbackURL: next,
          });
          if (e) return setError(messageFor(e));
          setSentTo(email);
        })}
      >
        <TextField label="Your name" name="name" autoComplete="name" required maxLength={120} />
        <TextField label="Work email" name="email" type="email" autoComplete="email" required />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          required
          hint="At least 10 characters."
        />
        <Button type="submit" disabled={pending}>
          {pending ? "Creating account…" : "Create account"}
        </Button>
      </form>
      <p className={s.legal}>
        By creating an account you agree to the{" "}
        <Link className={s.link} href="/terms">
          Terms
        </Link>{" "}
        and the{" "}
        <Link className={s.link} href="/privacy">
          Privacy policy
        </Link>
        .
      </p>
    </Shell>
  );
}

export function ForgotPasswordForm() {
  const { pending, error, setError, run } = useSubmit();
  const [sent, setSent] = useState(false);
  if (sent) {
    return (
      <Shell title="Check your email" lead="If an account exists for that address, a reset link is on its way. It expires in one hour.">
        <Link className={s.link} href="/sign-in">
          Back to sign in
        </Link>
      </Shell>
    );
  }
  return (
    <Shell title="Reset your password" lead="Enter your email and we’ll send you a link to choose a new password.">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <form
        className={s.form}
        onSubmit={run(async (form) => {
          const { error: e } = await authClient.requestPasswordReset({
            email: field(form, "email"),
            redirectTo: "/reset-password",
          });
          if (e) return setError(messageFor(e));
          setSent(true);
        })}
      >
        <TextField label="Email" name="email" type="email" autoComplete="email" required />
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send reset link"}
        </Button>
      </form>
    </Shell>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token");
  const { pending, error, setError, run } = useSubmit();

  if (!token || params.get("error")) {
    return (
      <Shell title="This link has expired" lead="Reset links work once and for one hour.">
        <Link className={s.link} href="/forgot-password">
          Ask for a new link
        </Link>
      </Shell>
    );
  }
  return (
    <Shell title="Choose a new password">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <form
        className={s.form}
        onSubmit={run(async (form) => {
          const { error: e } = await authClient.resetPassword({ newPassword: String(form.get("password") ?? ""), token });
          if (e) return setError(messageFor(e));
          router.push("/sign-in");
        })}
      >
        <TextField
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          required
          hint="At least 10 characters."
        />
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save password"}
        </Button>
      </form>
    </Shell>
  );
}

export function TwoFactorForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const { pending, error, setError, run } = useSubmit();
  const [useBackup, setUseBackup] = useState(false);
  return (
    <Shell
      title="Two-factor check"
      lead={
        useBackup
          ? "Enter one of the backup codes you saved when you turned on two-factor. Each code works once."
          : "Enter the 6-digit code from your authenticator app."
      }
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <form
        className={s.form}
        onSubmit={run(async (form) => {
          const code = field(form, "code");
          const { error: e } = useBackup
            ? await authClient.twoFactor.verifyBackupCode({ code })
            : await authClient.twoFactor.verifyTotp({ code });
          if (e) return setError(messageFor(e));
          router.push(next);
          router.refresh();
        })}
      >
        {useBackup ? (
          <TextField key="backup" label="Backup code" name="code" autoComplete="one-time-code" maxLength={40} required />
        ) : (
          <TextField
            key="app"
            label="Code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
          />
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Checking…" : "Continue"}
        </Button>
        <div className={s.row}>
          <span />
          <button
            type="button"
            className={s.linkButton}
            onClick={() => {
              setUseBackup((v) => !v);
              setError(null);
            }}
          >
            {useBackup ? "Use your authenticator app" : "Use a backup code"}
          </button>
        </div>
      </form>
    </Shell>
  );
}
