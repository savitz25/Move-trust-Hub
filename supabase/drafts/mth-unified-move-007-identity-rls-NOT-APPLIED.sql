-- NOT APPLIED.
-- Do not move this file into supabase/migrations.
-- Do not run it. Candidate 7 prepares this draft only.
-- R-AGGREGATE=HOLD. This file does not count rows and does not create unique indexes.
-- SCOPE_I=HOLD. Do not apply this on an ephemeral branch until that scope is authorized.
-- This draft is for the Move specialist database only.
-- It does not target the Ask production parent.
-- It does not copy research, notes, inventories, plans, or comparisons.
-- GoTrue createUser is not in the same transaction as the link insert.
-- The application uses a lease, mth_find_provisioned_user_by_ask_sub, and a compensating delete.
-- A short-lived assertion is not the revocation mechanism.
-- Unlink sets revoked_at and does not delete saved_* rows.
-- Account deletion must delete this link explicitly before deleting auth.users.
-- ON DELETE RESTRICT blocks deleting the auth user while the link remains.

create table if not exists public.consumer_identity_links (
  ask_sub text not null,
  move_user_id uuid not null,
  method text not null,
  linked_at timestamptz not null,
  revoked_at timestamptz,
  revoked_before_at timestamptz,
  session_generation bigint not null default 0,
  constraint consumer_identity_links_pkey primary key (ask_sub),
  constraint consumer_identity_links_move_user_key unique (move_user_id),
  constraint consumer_identity_links_move_user_id_fkey
    foreign key (move_user_id) references auth.users (id) on delete restrict,
  constraint consumer_identity_links_method_check check (
    method in ('verified_ownership', 'new_specialist_account')
  ),
  constraint consumer_identity_links_ask_sub_check check (
    char_length(ask_sub) between 1 and 200
    and position('@' in ask_sub) = 0
    and position(' ' in ask_sub) = 0
  ),
  constraint consumer_identity_links_unlink_check check (
    revoked_at is null or revoked_at >= linked_at
  ),
  constraint consumer_identity_links_generation_check check (session_generation >= 0)
);

create table if not exists public.consumed_assertions (
  jti text not null,
  ask_sub text not null,
  audience text not null,
  expires_at timestamptz not null,
  consumed_at timestamptz not null default now(),
  constraint consumed_assertions_pkey primary key (jti),
  constraint consumed_assertions_jti_check check (
    char_length(jti) between 1 and 200
    and position('@' in jti) = 0
  ),
  constraint consumed_assertions_audience_check check (
    char_length(audience) between 1 and 200
    and position(' ' in audience) = 0
  ),
  constraint consumed_assertions_ask_sub_check check (
    char_length(ask_sub) between 1 and 200
    and position('@' in ask_sub) = 0
  )
);

create table if not exists public.mth_provision_leases (
  ask_sub text primary key,
  lease_token uuid not null,
  expires_at timestamptz not null,
  constraint mth_provision_leases_ask_sub_check check (
    char_length(ask_sub) between 1 and 200
    and position('@' in ask_sub) = 0
    and position(' ' in ask_sub) = 0
  )
);

alter table public.consumer_identity_links enable row level security;
alter table public.consumer_identity_links force row level security;
alter table public.consumed_assertions enable row level security;
alter table public.consumed_assertions force row level security;
alter table public.mth_provision_leases enable row level security;
alter table public.mth_provision_leases force row level security;

revoke all on table public.consumer_identity_links from public, anon, authenticated;
revoke all on table public.consumed_assertions from public, anon, authenticated;
revoke all on table public.mth_provision_leases from public, anon, authenticated;

create index if not exists consumed_assertions_expires_at_idx
  on public.consumed_assertions (expires_at);

alter table public.consumed_assertions
  drop constraint if exists consumed_assertions_link_fkey;
alter table public.consumed_assertions
  add constraint consumed_assertions_link_fkey
  foreign key (ask_sub) references public.consumer_identity_links (ask_sub);

create or replace function public.mth_purge_consumed_assertions(p_now timestamptz)
returns bigint
language sql
set search_path = pg_catalog
as $$
  with removed as (
    delete from public.consumed_assertions
    where expires_at < p_now
    returning 1
  )
  select count(*)::bigint from removed;
$$;

revoke all on function public.mth_purge_consumed_assertions(timestamptz) from public, anon, authenticated;
grant execute on function public.mth_purge_consumed_assertions(timestamptz) to service_role;

create or replace function public.mth_find_provisioned_user_by_ask_sub(p_ask_sub text)
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, auth
as $$
  select u.id
  from auth.users u
  where u.deleted_at is null
    and u.raw_app_meta_data ->> 'mth_provision_ask_sub' = p_ask_sub
  order by u.created_at asc
  limit 1;
$$;

revoke all on function public.mth_find_provisioned_user_by_ask_sub(text) from public, anon, authenticated;
grant execute on function public.mth_find_provisioned_user_by_ask_sub(text) to service_role;

create or replace function public.mth_acquire_provision_lease(
  p_ask_sub text,
  p_lease_token uuid,
  p_ttl_seconds integer
) returns boolean
language plpgsql
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.now();
begin
  if p_ttl_seconds is null or p_ttl_seconds < 1 or p_ttl_seconds > 30 then
    raise exception 'lease_ttl_rejected';
  end if;
  insert into public.mth_provision_leases as lease (ask_sub, lease_token, expires_at)
  values (p_ask_sub, p_lease_token, v_now + make_interval(secs => p_ttl_seconds))
  on conflict (ask_sub) do update
    set lease_token = excluded.lease_token,
        expires_at = excluded.expires_at
    where lease.expires_at <= v_now;
  return exists (
    select 1
    from public.mth_provision_leases held
    where held.ask_sub = p_ask_sub
      and held.lease_token = p_lease_token
  );
end;
$$;

revoke all on function public.mth_acquire_provision_lease(text, uuid, integer) from public, anon, authenticated;
grant execute on function public.mth_acquire_provision_lease(text, uuid, integer) to service_role;

create or replace function public.mth_link_new_specialist_account(
  p_ask_sub text,
  p_move_user_id uuid,
  p_now timestamptz
) returns uuid
language plpgsql
set search_path = pg_catalog
as $$
declare
  v_canonical uuid;
begin
  if p_move_user_id is null then
    raise exception 'move_user_missing';
  end if;
  if not exists (
    select 1 from auth.users u
    where u.id = p_move_user_id and u.deleted_at is null
  ) then
    raise exception 'move_user_not_found';
  end if;
  if exists (
    select 1 from public.consumer_identity_links existing
    where existing.ask_sub = p_ask_sub and existing.revoked_at is not null
  ) then
    raise exception 'LINK_REVOKED';
  end if;
  insert into public.consumer_identity_links (
    ask_sub, move_user_id, method, linked_at, session_generation
  ) values (
    p_ask_sub, p_move_user_id, 'new_specialist_account', p_now, 0
  )
  on conflict (ask_sub) do nothing;
  select existing.move_user_id into v_canonical
  from public.consumer_identity_links existing
  where existing.ask_sub = p_ask_sub;
  return v_canonical;
end;
$$;

revoke all on function public.mth_link_new_specialist_account(text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.mth_link_new_specialist_account(text, uuid, timestamptz) to service_role;

create or replace function public.mth_session_is_active()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_app jsonb;
  v_gen_text text;
  v_fed boolean;
  v_gen bigint;
  v_iat bigint;
begin
  if v_uid is null then
    return false;
  end if;

  v_app := coalesce(auth.jwt() -> 'app_metadata', '{}'::jsonb);
  v_fed := coalesce((v_app ->> 'mth_federated')::boolean, false);
  v_gen_text := v_app ->> 'session_generation';

  -- A provision stamp is not a native session. This shortcut does not treat
  -- an unreadable link as absence: the function is installed with the table.
  -- A marker-free native session stays allowed without a link row.
  if not v_fed
     and v_gen_text is null
     and (
       v_app -> 'mth_provision_ask_sub' is null
       or v_app -> 'mth_provision_ask_sub' = 'null'::jsonb
     )
  then
    return true;
  end if;

  if v_gen_text is null or v_gen_text !~ '^[0-9]+$' then
    return false;
  end if;
  v_gen := v_gen_text::bigint;
  v_iat := coalesce((auth.jwt() ->> 'iat')::bigint, 0);

  return exists (
    select 1
    from public.consumer_identity_links l
    where l.move_user_id = v_uid
      and l.revoked_at is null
      and l.session_generation = v_gen
      and (l.revoked_before_at is null or v_iat >= floor(extract(epoch from l.revoked_before_at))::bigint)
  );
end;
$$;

revoke all on function public.mth_session_is_active() from public, anon;
grant execute on function public.mth_session_is_active() to authenticated;

-- User-id session revocation. GoTrue admin signOut requires the subject's
-- access token, which an Ask unlink request does not carry. NOT APPLIED.
create or replace function public.mth_revoke_move_sessions(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = auth, pg_catalog
as $$
begin
  if p_user_id is null then
    raise exception 'user_required';
  end if;
  update auth.refresh_tokens
  set revoked = true
  where user_id::text = p_user_id::text;
  delete from auth.sessions
  where user_id::text = p_user_id::text;
end;
$$;

revoke all on function public.mth_revoke_move_sessions(uuid) from public, anon, authenticated;
grant execute on function public.mth_revoke_move_sessions(uuid) to service_role;

-- Replace saved_* policies. Names of the live policies are dropped by scan
-- because this draft was not allowed to re-read production.
do $$
declare
  r record;
begin
  for r in
    select pol.polname, cls.relname
    from pg_policy pol
    join pg_class cls on cls.oid = pol.polrelid
    join pg_namespace nsp on nsp.oid = cls.relnamespace
    where nsp.nspname = 'public'
      and cls.relname in ('saved_move_plans', 'saved_inventories', 'saved_movers', 'saved_comparisons')
  loop
    execute format('drop policy if exists %I on public.%I', r.polname, r.relname);
  end loop;
end
$$;

revoke all on table public.saved_move_plans from public, anon, authenticated;
revoke all on table public.saved_inventories from public, anon, authenticated;
revoke all on table public.saved_movers from public, anon, authenticated;
revoke all on table public.saved_comparisons from public, anon, authenticated;

grant select, insert, update, delete on table public.saved_move_plans to authenticated;
grant select, insert, update, delete on table public.saved_inventories to authenticated;
grant select, insert, update, delete on table public.saved_movers to authenticated;
grant select, insert, update, delete on table public.saved_comparisons to authenticated;

create policy saved_move_plans_owner_active on public.saved_move_plans
  for all to authenticated
  using (auth.uid() = user_id and public.mth_session_is_active())
  with check (auth.uid() = user_id and public.mth_session_is_active());
create policy saved_inventories_owner_active on public.saved_inventories
  for all to authenticated
  using (auth.uid() = user_id and public.mth_session_is_active())
  with check (auth.uid() = user_id and public.mth_session_is_active());
create policy saved_movers_owner_active on public.saved_movers
  for all to authenticated
  using (auth.uid() = user_id and public.mth_session_is_active())
  with check (auth.uid() = user_id and public.mth_session_is_active());
create policy saved_comparisons_owner_active on public.saved_comparisons
  for all to authenticated
  using (auth.uid() = user_id and public.mth_session_is_active())
  with check (auth.uid() = user_id and public.mth_session_is_active());

alter table public.network_auth_handoffs force row level security;
revoke all on table public.network_auth_handoffs from public, anon, authenticated;

-- No anon or authenticated policy is created for the identity tables.
-- Do not expand public.mth_get_directory_company.
-- Pre-existing search_path warnings stay out of this draft.

-- ROLLBACK. NOT APPLIED.
-- Run this section only to remove Candidate 7 objects.
-- It does not delete saved_* customer rows.
-- It does not restore the previous anon grants. Restoring those over-grants
-- requires a separate reviewed snapshot taken before this draft is applied.
-- drop policy if exists saved_comparisons_owner_active on public.saved_comparisons;
-- drop policy if exists saved_movers_owner_active on public.saved_movers;
-- drop policy if exists saved_inventories_owner_active on public.saved_inventories;
-- drop policy if exists saved_move_plans_owner_active on public.saved_move_plans;
-- drop function if exists public.mth_revoke_move_sessions(uuid);
-- drop function if exists public.mth_session_is_active();
-- drop function if exists public.mth_link_new_specialist_account(text, uuid, timestamptz);
-- drop function if exists public.mth_acquire_provision_lease(text, uuid, integer);
-- drop function if exists public.mth_find_provisioned_user_by_ask_sub(text);
-- drop function if exists public.mth_purge_consumed_assertions(timestamptz);
-- drop table if exists public.mth_provision_leases;
-- drop table if exists public.consumed_assertions;
-- drop table if exists public.consumer_identity_links;
