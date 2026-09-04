import type { NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    // `api/keepalive` is excluded on purpose: it is called by Vercel Cron with
    // no session cookie, so the auth gate below would redirect it to /login and
    // it would never reach Supabase. It authenticates itself with CRON_SECRET.
    "/((?!api/keepalive|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
