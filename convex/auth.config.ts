// Convex valida los JWT emitidos por Clerk. El issuer vive como variable de entorno
// del deployment de Convex (ver .env.convex / scripts/sync-convex-env.sh).
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
};
