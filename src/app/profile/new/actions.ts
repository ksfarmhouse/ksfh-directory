"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { isValidStateCode } from "@/lib/states";
import { createClient } from "@/lib/supabase/server";
import type {
  EmploymentStatus,
  RelationshipStatus,
  YearInSchool,
} from "@/lib/types";

const YEAR_VALUES: YearInSchool[] = [
  "Freshman",
  "Sophomore",
  "Junior",
  "Senior",
];

const RELATIONSHIP_VALUES: RelationshipStatus[] = [
  "single",
  "dating",
  "engaged",
  "married",
  "unknown",
];

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

function nullable(value: FormDataEntryValue | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

/** Case- and spacing-insensitive key for comparing two brothers' names. */
function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

function extFromMime(mime: string): string {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  return "bin";
}

export async function claimStubProfile(formData: FormData) {
  const stubId = formData.get("stub_id");
  if (typeof stubId !== "string" || !stubId) {
    throw new Error("Pick your name from the list to claim your profile");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data, error } = await supabase.rpc("claim_stub_profile", {
    stub_id: stubId,
  });
  if (error) {
    console.error("[claimStubProfile] failed", {
      userId: user.id,
      stubId,
      pgCode: error.code,
      pgMessage: error.message,
      pgDetails: error.details,
      pgHint: error.hint,
    });
    throw new Error(error.message);
  }

  revalidatePath("/directory");
  revalidatePath("/family-tree");
  redirect(`/profile/${data}/edit`);
}

export async function createOwnProfile(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Defense against double-create (e.g., a tab left open after a successful
  // claim in another tab). The middleware already redirects users with a
  // profile away from /profile/new, but the action itself shouldn't trust that.
  const { data: existing } = await supabase
    .from("profiles")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (existing) {
    redirect(`/profile/${existing.id}`);
  }

  const fullName = nullable(formData.get("full_name"));
  const pledgeClass = nullable(formData.get("pledge_class"));
  if (!fullName || !pledgeClass) {
    throw new Error("Full name and pledge class are required");
  }

  // Someone already in the family tree who fills out this form instead of using
  // the claim list ends up with a second profile, and their tree connections
  // stay stranded on the unclaimed stub. Catch that here.
  //
  // Matched on name *and* pledge class, never name alone: brothers can share a
  // name across classes, and claiming the wrong one would graft someone into
  // another family. Same name + same class is effectively always the same man.
  const { data: stubMatches } = await supabase
    .from("profiles")
    .select("id, full_name")
    .is("user_id", null)
    .eq("hidden", false)
    .eq("pledge_class", pledgeClass);

  const duplicates = (stubMatches ?? []).filter(
    (s) => normalizeName(s.full_name) === normalizeName(fullName),
  );
  // Name is unique within a pledge class, so a single match is the same man —
  // claim his stub instead of creating a second profile. More than one match
  // shouldn't be possible; if it ever is, fall through and create a new profile
  // rather than guess which family to graft him into.
  const stubToClaim = duplicates.length === 1 ? duplicates[0].id : null;

  const relationshipRaw = nullable(formData.get("relationship_status"));
  const relationship =
    relationshipRaw &&
    RELATIONSHIP_VALUES.includes(relationshipRaw as RelationshipStatus)
      ? (relationshipRaw as RelationshipStatus)
      : null;

  let avatarPath: string | null = null;
  const avatar = formData.get("avatar");
  if (avatar instanceof File && avatar.size > 0) {
    if (!avatar.type.startsWith("image/")) {
      throw new Error("Avatar must be an image");
    }
    if (avatar.size > MAX_AVATAR_BYTES) {
      throw new Error("Avatar must be 5 MB or smaller");
    }
    const path = `${user.id}/${Date.now()}.${extFromMime(avatar.type)}`;
    const { error: uploadError } = await supabase.storage
      .from("avatars")
      .upload(path, avatar, {
        contentType: avatar.type,
        upsert: false,
      });
    if (uploadError) {
      console.error("[createOwnProfile] avatar upload failed", {
        userId: user.id,
        path,
        uploadError,
      });
      throw new Error(`Avatar upload failed: ${uploadError.message}`);
    }
    avatarPath = path;
  }

  const stateRaw = nullable(formData.get("state"));
  const state = stateRaw && isValidStateCode(stateRaw) ? stateRaw : null;

  const birthdayRaw = nullable(formData.get("birthday"));
  const birthday =
    birthdayRaw && /^\d{4}-\d{2}-\d{2}$/.test(birthdayRaw)
      ? birthdayRaw
      : null;

  const bigBrotherId = nullable(formData.get("big_brother_id"));

  const employmentRaw = nullable(formData.get("employment_status"));
  const employmentStatus: EmploymentStatus =
    employmentRaw === "postgrad"
      ? "postgrad"
      : employmentRaw === "student"
        ? "student"
        : "employed";
  const isEmployed = employmentStatus === "employed";
  const isStudent = employmentStatus === "student";
  const gradYearRaw = nullable(formData.get("grad_year"));
  const gradYearParsed = gradYearRaw ? parseInt(gradYearRaw, 10) : NaN;
  const gradYear =
    !isEmployed && Number.isFinite(gradYearParsed) ? gradYearParsed : null;
  const yearRaw = nullable(formData.get("year_in_school"));
  const yearInSchool: YearInSchool | null =
    isStudent && yearRaw && YEAR_VALUES.includes(yearRaw as YearInSchool)
      ? (yearRaw as YearInSchool)
      : null;

  const fields = {
      full_name: fullName,
      pledge_class: pledgeClass,
      employment_status: employmentStatus,
      company: isEmployed ? nullable(formData.get("company")) : null,
      position: isEmployed ? nullable(formData.get("position")) : null,
      university: !isEmployed ? nullable(formData.get("university")) : null,
      grad_year: gradYear,
      year_in_school: yearInSchool,
      city: nullable(formData.get("city")),
      state,
      phone: nullable(formData.get("phone")),
      personal_email:
        nullable(formData.get("personal_email")) ?? user.email ?? null,
      home_address: nullable(formData.get("home_address")),
      birthday,
      relationship_status: relationship,
      partner_name: nullable(formData.get("partner_name")),
      avatar_path: avatarPath,
  };

  let data: { id: string } | null = null;
  let error: { code?: string; message: string; details?: string | null; hint?: string | null } | null = null;

  if (stubToClaim) {
    // Attach the auth user to the stub first (SECURITY DEFINER RPC — RLS won't
    // let us update a row whose user_id is still null), then write their
    // details onto it. The stub's big_brother_id is preserved unless they
    // picked one themselves, so their place in the tree survives the merge.
    const { error: claimError } = await supabase.rpc("claim_stub_profile", {
      stub_id: stubToClaim,
    });
    if (claimError) {
      console.error("[createOwnProfile] auto-claim failed", {
        userId: user.id,
        stubToClaim,
        claimError,
      });
      throw new Error(claimError.message);
    }
    const merged = bigBrotherId ? { ...fields, big_brother_id: bigBrotherId } : fields;
    const res = await supabase
      .from("profiles")
      .update(merged)
      .eq("id", stubToClaim)
      .select("id")
      .single();
    data = res.data;
    error = res.error;
  } else {
    const res = await supabase
      .from("profiles")
      .insert({
        ...fields,
        user_id: user.id,
        big_brother_id: bigBrotherId,
        claimed_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    data = res.data;
    error = res.error;
  }

  if (error || !data) {
    console.error("[createOwnProfile] save failed", {
      userId: user.id,
      mergedIntoStub: stubToClaim,
      pgCode: error?.code,
      pgMessage: error?.message,
      pgDetails: error?.details,
      pgHint: error?.hint,
    });
    throw new Error(error?.message ?? "Could not save your profile");
  }

  revalidatePath("/directory");
  // The tree changes shape when a stub becomes a claimed profile.
  if (stubToClaim) revalidatePath("/family-tree");
  redirect(`/profile/${data.id}`);
}
