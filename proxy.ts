import { clerkMiddleware } from "@clerk/nextjs/server";

// Clerk session handling only. Authorization is enforced in Convex functions,
// not here: every page is public and the data layer decides what a user may see.
export default clerkMiddleware();

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
