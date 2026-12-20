import "server-only";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins/two-factor";
import { eq } from "drizzle-orm";
import { SOCIAL_SIGN_IN_ERROR, type SocialProvider } from "@/components/auth/social-sign-in";
import { getDb } from "@/db";
import { account, authRateLimit, session, twoFactor as twoFactorTable, user, verification } from "@/db/schema";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { googleCredentials } from "@/lib/integrations/google";
import { microsoftCredentials } from "@/lib/integrations/microsoft";

/** Sign-in asks for identity only; mailbox access is a separate, explicit connection. */
const IDENTITY_SCOPES = ["openid", "email", "profile"];

/**
 * Where Better Auth finishes a social sign-in. Its two-factor plugin only challenges password
 * sign-in, so the hooks below refuse what it would let through here.
 */
const SOCIAL_CALLBACK_PATH = "/callback/:id";

/** Social providers whose client id and secret are both configured. */
export function socialSignInProviders(): SocialProvider[] {
  return [googleCredentials() ? "google" : null, microsoftCredentials() ? "microsoft" : null].filter(
    (provider): provider is SocialProvider => provider !== null,
  );
}

function socialProviders(): NonNullable<BetterAuthOptions["socialProviders"]> {
  const google = googleCredentials();
  const microsoft = microsoftCredentials();
  return {
    ...(google
      ? {
          google: {
            ...google,
            disableDefaultScope: true,
            scope: IDENTITY_SCOPES,
            prompt: "select_account" as const,
            // Only the redirect flow, which runs the hooks below, may sign people in.
            disableIdTokenSignIn: true,
          },
        }
      : {}),
    ...(microsoft
      ? {
          microsoft: {
            clientId: microsoft.clientId,
            clientSecret: microsoft.clientSecret,
            tenantId: microsoft.tenantId,
            disableDefaultScope: true,
            scope: IDENTITY_SCOPES,
            prompt: "select_account" as const,
            disableIdTokenSignIn: true,
            // The photo needs User.Read, which sign-in doesn't ask for.
            disableProfilePhoto: true,
          },
        }
      : {}),
  };
}

function createAuth() {
  return betterAuth({
    appName: "RoundPath",
    baseURL: env.APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: { user, session, account, verification, twoFactor: twoFactorTable, rateLimit: authRateLimit },
    }),
    // Better Auth's built-in limits (strictest on sign-in and password reset), counted in the
    // database so they hold across serverless instances.
    rateLimit: { enabled: true, storage: "database" },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 10,
      sendResetPassword: async ({ user: u, url }) => {
        await sendEmail({
          to: u.email,
          subject: "Reset your RoundPath password",
          text: `Hi ${u.name},\n\nUse this link to choose a new password. It expires in one hour.\n\n${url}\n\nIf you didn’t ask for this, ignore this email; your password stays the same.`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      // An unverified sign-in attempt sends a fresh link instead of failing silently.
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user: u, url }) => {
        await sendEmail({
          to: u.email,
          subject: "Confirm your email for RoundPath",
          text: `Hi ${u.name},\n\nConfirm your email to finish creating your RoundPath account:\n\n${url}\n\nIf you didn’t sign up, ignore this email.`,
        });
      },
    },
    socialProviders: socialProviders(),
    account: {
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        // No provider is trusted by name: a social sign-in joins an existing account only when
        // the provider asserts the email is verified and it matches an account whose email is
        // confirmed (Better Auth's defaults; different emails never link).
        trustedProviders: [],
        allowDifferentEmails: false,
      },
    },
    // OAuth failures that carry no page of their own (an expired or replayed state) land on sign-in.
    onAPIError: { errorURL: "/sign-in" },
    databaseHooks: {
      user: {
        create: {
          // A provider that doesn't vouch for the address could let someone claim another
          // person's email and be linked to that person's account later.
          before: async (newUser, ctx) => {
            if (ctx?.path === SOCIAL_CALLBACK_PATH && !newUser.emailVerified) {
              throw new APIError("FORBIDDEN", {
                code: SOCIAL_SIGN_IN_ERROR.unverifiedEmail,
                message: "The provider has not verified this email address.",
              });
            }
          },
        },
      },
      session: {
        create: {
          // Two-factor is only checked on password sign-in, so accounts that turned it on can't
          // sign in with Google or Microsoft: they use their password and their code.
          before: async (newSession, ctx) => {
            if (ctx?.path !== SOCIAL_CALLBACK_PATH) return;
            const [row] = await getDb()
              .select({ twoFactorEnabled: user.twoFactorEnabled })
              .from(user)
              .where(eq(user.id, newSession.userId))
              .limit(1);
            if (row?.twoFactorEnabled) {
              throw new APIError("FORBIDDEN", {
                code: SOCIAL_SIGN_IN_ERROR.twoFactor,
                message: "Two-factor accounts sign in with their password.",
              });
            }
          },
        },
      },
    },
    plugins: [twoFactor({ issuer: "RoundPath" }), nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let instance: Auth | undefined;

/** Better Auth, configured on first use so builds need no secrets. */
export function getAuth(): Auth {
  instance ??= createAuth();
  return instance;
}
