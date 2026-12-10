import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

// Where a new sign-in waits until an admin approves them (see the admin page).
export default async function PendingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, pledge_class, approved")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!profile) redirect("/profile/new");
  if (profile.approved) redirect("/directory");

  return (
    <div className="max-w-xl mx-auto px-4 py-16">
      <h1 className="text-2xl sm:text-3xl font-bold text-fh-green tracking-tight">
        Almost there
      </h1>
      <div className="h-1 w-12 bg-fh-gold mt-2 mb-6" />
      <p className="text-fh-green mb-2">
        Thanks, {profile.full_name} ({profile.pledge_class}). An admin has to
        approve you before you can see the directory.
      </p>
      <p className="text-sm text-fh-gray-light mb-8">
        Check back later. If it&apos;s taking a while, reach out to the alumni
        chair.
      </p>
      <form action="/auth/signout" method="post">
        <button
          type="submit"
          className="h-10 px-5 rounded-md border border-fh-green/30 text-fh-green font-semibold hover:bg-fh-green/5 transition"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}
