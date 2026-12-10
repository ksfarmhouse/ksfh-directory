-- Member approval.
--
-- Before this, any Google account that signed in could read every profile
-- (phone, address, birthday). Now a new sign-in enters their name and pledge
-- class, then waits on /pending until an admin approves them. Only approved
-- members (and admins) can see other profiles.
--
-- Run in the Supabase SQL Editor. Everyone who already has a claimed profile
-- is approved, so nobody currently using the site gets locked out. Running it
-- again later is safe: it won't approve anyone who signed up since.

-- ---------------------------------------------------------------------------
-- approved flag (existing members are approved, only the first time)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'approved'
  ) then
    alter table public.profiles add column approved boolean not null default false;
    update public.profiles set approved = true where user_id is not null;
  end if;
end$$;

-- True while a pending sign-in is attached to a family-tree profile they
-- claimed, so denying them un-claims it instead of deleting it.
alter table public.profiles
  add column if not exists claimed_from_tree boolean not null default false;

-- ---------------------------------------------------------------------------
-- helper: is this user an approved member (or an admin)?
-- ---------------------------------------------------------------------------
create or replace function public.is_member(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin(uid) or exists (
    select 1 from public.profiles p where p.user_id = uid and p.approved
  );
$$;

grant execute on function public.is_member(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS: only members see profiles; a pending user sees only their own
-- ---------------------------------------------------------------------------
drop policy if exists "profiles_select_authenticated" on public.profiles;
drop policy if exists "profiles_select_members" on public.profiles;
create policy "profiles_select_members"
on public.profiles for select
to authenticated
using ((select public.is_member(auth.uid())) or user_id = auth.uid());

-- A new profile can't approve itself.
drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self"
on public.profiles for insert
to authenticated
with check (
  user_id = auth.uid()
  and is_admin = false
  and approved = false
  and claimed_from_tree = false
);

-- Avatar listing follows the same rule.
drop policy if exists "avatars_read_authenticated" on storage.objects;
drop policy if exists "avatars_read_members" on storage.objects;
create policy "avatars_read_members"
on storage.objects for select
to authenticated
using (bucket_id = 'avatars' and (select public.is_member(auth.uid())));

-- ---------------------------------------------------------------------------
-- Guard trigger: non-admins can't approve themselves
-- (same as 0014, plus the approved check)
-- ---------------------------------------------------------------------------
create or replace function public.guard_profile_admin_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_self_claim boolean;
begin
  -- No JWT (service role / SQL Editor / cascade from auth.users delete).
  if v_uid is null then
    return new;
  end if;

  if public.is_admin(v_uid) then
    return new;
  end if;

  v_self_claim := old.user_id is null and new.user_id = v_uid;

  if new.is_admin is distinct from old.is_admin then
    raise exception 'Only admins can change admin status';
  end if;

  if new.approved and not old.approved then
    raise exception 'Only admins can approve members';
  end if;

  if new.claimed_from_tree is distinct from old.claimed_from_tree and not v_self_claim then
    raise exception 'Only admins can change claimed_from_tree';
  end if;

  if new.user_id is distinct from old.user_id and not v_self_claim then
    raise exception 'Only admins can reassign profile ownership';
  end if;

  if new.claimed_at is distinct from old.claimed_at and not v_self_claim then
    raise exception 'Only admins can set claimed_at';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Claiming a family-tree profile always starts pending
-- (same as 0012, plus approved = false)
-- ---------------------------------------------------------------------------
create or replace function public.claim_stub_profile(stub_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  if exists (select 1 from public.profiles where user_id = v_uid) then
    raise exception 'You already have a profile';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = stub_id and user_id is null and hidden = false
  ) then
    raise exception 'Profile not found or already claimed';
  end if;

  update public.profiles
  set user_id = v_uid,
      claimed_at = now(),
      approved = false,
      claimed_from_tree = true
  where id = stub_id;

  return stub_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Find a new brother's family-tree profile by name + pledge class, without
-- letting pending users list everyone. Returns null unless exactly one matches.
-- ---------------------------------------------------------------------------
create or replace function public.find_unclaimed_stub(p_full_name text, p_pledge_class text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select case when count(*) = 1 then min(id::text)::uuid end
  from public.profiles
  where user_id is null
    and hidden = false
    and pledge_class = p_pledge_class
    and lower(regexp_replace(trim(full_name), '\s+', ' ', 'g'))
      = lower(regexp_replace(trim(p_full_name), '\s+', ' ', 'g'));
$$;

grant execute on function public.find_unclaimed_stub(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin: approve or deny a pending sign-in
-- ---------------------------------------------------------------------------
create or replace function public.approve_member(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'Only admins can approve members';
  end if;

  update public.profiles
  set approved = true
  where id = p_profile_id and user_id is not null;
end;
$$;

-- A profile made at sign-up is deleted. A family-tree profile someone claimed
-- goes back to unclaimed (contact details they typed are cleared) so the tree
-- keeps its place.
create or replace function public.deny_member(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'Only admins can deny members';
  end if;

  delete from public.profiles
  where id = p_profile_id
    and not approved
    and not claimed_from_tree;

  update public.profiles
  set user_id = null,
      claimed_at = null,
      claimed_from_tree = false,
      phone = null,
      personal_email = null,
      home_address = null,
      birthday = null,
      avatar_path = null,
      relationship_status = null,
      partner_name = null,
      company = null,
      position = null,
      university = null,
      grad_year = null,
      year_in_school = null,
      city = null,
      state = null
  where id = p_profile_id
    and not approved;
end;
$$;

grant execute on function public.approve_member(uuid) to authenticated;
grant execute on function public.deny_member(uuid) to authenticated;
