import { clerkMiddleware } from "@clerk/nextjs/server";

// Makes the session readable on the server and protects nothing by path: each page calls `auth.protect()`,
// and the API routes answer 401 themselves.
export default clerkMiddleware(
  // The app's own pages, not the hosted ones of Clerk, which would be in English.
  { signInUrl: "/sign-in", signUpUrl: "/sign-up" },
);

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
