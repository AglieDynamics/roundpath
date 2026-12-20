"use client";

import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/** Browser auth client. Same origin as the app, so no base URL is needed. */
export const authClient = createAuthClient({
  // Sign-in returns `twoFactorRedirect: true` for accounts with 2FA; the form routes to /two-factor.
  plugins: [twoFactorClient()],
});
