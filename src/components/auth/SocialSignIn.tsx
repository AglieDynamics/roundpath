"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { ProviderIcon } from "./ProviderIcon";
import s from "./auth.module.css";
import { SOCIAL_PROVIDER_LABEL, type SocialProvider } from "./social-sign-in";

/**
 * "Continue with Google / Microsoft" above the email form. Only providers configured on the
 * server are passed in; with none, nothing renders. A successful start leaves the page for
 * the provider, so the button stays busy until the browser navigates.
 */
export function SocialSignIn({
  providers,
  next,
  returnTo,
  onError,
}: {
  providers: readonly SocialProvider[];
  /** Where to land after signing in. */
  next: string;
  /** This page, where Better Auth sends the person back with `?error=` if the sign-in fails. */
  returnTo: "/sign-in" | "/sign-up";
  onError: (message: string) => void;
}) {
  const [starting, setStarting] = useState<SocialProvider | null>(null);
  if (providers.length === 0) return null;

  const start = async (provider: SocialProvider) => {
    setStarting(provider);
    try {
      const { error } = await authClient.signIn.social({
        provider,
        callbackURL: next,
        errorCallbackURL: `${returnTo}?next=${encodeURIComponent(next)}`,
      });
      if (error) {
        onError(`We couldn’t start signing in with ${SOCIAL_PROVIDER_LABEL[provider]}. Try again, or use your email and password.`);
        setStarting(null);
      }
    } catch {
      onError("We couldn’t reach RoundPath. Check your connection and try again.");
      setStarting(null);
    }
  };

  return (
    <>
      <div className={s.social}>
        {providers.map((provider) => (
          <button
            key={provider}
            type="button"
            className={s.socialButton}
            onClick={() => start(provider)}
            disabled={starting !== null}
            aria-busy={starting === provider}
          >
            <ProviderIcon provider={provider} />
            <span>{starting === provider ? "Opening…" : `Continue with ${SOCIAL_PROVIDER_LABEL[provider]}`}</span>
          </button>
        ))}
      </div>
      <p className={s.divider}>
        <span>or use your email</span>
      </p>
    </>
  );
}
