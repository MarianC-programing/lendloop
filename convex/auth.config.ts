import type { AuthConfig } from "convex/server";

// Convex validates the JWTs issued by Clerk. The issuer lives as a Convex
// deployment environment variable (see .env.convex / scripts/sync-convex-env.sh).
const authConfig: AuthConfig = {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
};

export default authConfig;
