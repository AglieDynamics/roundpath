import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins/two-factor";
import { getDb } from "@/db";
import { account, authRateLimit, session, twoFactor as twoFactorTable, user, verification } from "@/db/schema";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";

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
