import { sendSignupAlert } from "@/lib/email";
import { createAdminClient } from "@/lib/supabase/admin";

/// <summary>
/// Emails the chapter inbox that a profile is waiting for approval.
/// Never throws: a failed email shouldn't stop anyone from signing up.
/// </summary>
/// <param name="profileId">The pending profile.</param>
export async function alertAdminsOfSignup(profileId: string): Promise<void> {
  try {
    const admin = createAdminClient();

    const { data: profile } = await admin
      .from("profiles")
      .select("full_name, pledge_class, user_id, approved, claimed_from_tree")
      .eq("id", profileId)
      .maybeSingle();
    if (!profile?.user_id || profile.approved) return;

    const { data: signUp } = await admin.auth.admin.getUserById(profile.user_id);

    await sendSignupAlert({
      fullName: profile.full_name,
      pledgeClass: profile.pledge_class,
      signInEmail: signUp.user?.email ?? null,
      claimedFromTree: profile.claimed_from_tree,
    });
  } catch (err) {
    console.error("[alertAdminsOfSignup] failed", { profileId, err });
  }
}
