import { createClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";

import type { Database } from "@/lib/types";

// Supabase pauses free-tier projects after ~7 days without activity, and a
// paused project has to be restored by hand in the dashboard — no request can
// wake it. Vercel Cron hits this route nightly (see vercel.json) so the
// project never goes idle long enough to be paused in the first place.
//
// This route is excluded from the auth gate in src/proxy.ts, because the cron
// request carries no session cookie and would otherwise be bounced to /login
// before it ever reached Supabase.

// A cold Supabase instance can be slow to answer the first query; give it more
// room than the platform default so a slow wake-up isn't recorded as a failure.
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;

  // Vercel Cron automatically sends `Authorization: Bearer $CRON_SECRET` when
  // that env var is set on the project. If it isn't set we still run, so the
  // keepalive works before it's configured — the response says it's unguarded.
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Prefer the service role: it bypasses RLS, so a real row count comes back
  // and this doubles as a health check. The anon key still reaches Postgres
  // (RLS just filters the rows away), which is all the keepalive itself needs.
  const key = serviceKey ?? anonKey;
  if (!url || !key) {
    return Response.json(
      { ok: false, error: "Supabase env vars are not configured" },
      { status: 500 },
    );
  }

  const supabase = createClient<Database>(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const startedAt = Date.now();
  const { count, error } = await supabase
    .from("pledge_classes")
    .select("name", { count: "exact", head: true });
  const ms = Date.now() - startedAt;

  if (error) {
    return Response.json(
      { ok: false, error: error.message, ms },
      { status: 500 },
    );
  }

  return Response.json({
    ok: true,
    pledgeClasses: count,
    ms,
    usedServiceRole: Boolean(serviceKey),
    guarded: Boolean(secret),
    at: new Date().toISOString(),
  });
}
