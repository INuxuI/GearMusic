-- GearMusic social security migration.
--
-- Apply this file in the Supabase Dashboard -> SQL Editor for project
-- ddbwpodxcdprhjftttkl. It is safe to run more than once: policies are
-- dropped and recreated, and indexes use IF NOT EXISTS.
--
-- What it does:
--   * blocks anonymous access to profiles, listening_status and friends;
--   * lets a signed-in user read only their own row and their friends' rows;
--   * keeps username search working through a minimal SECURITY DEFINER RPC;
--   * stops publishing jam_code/context and forces a server-side updated_at;
--   * keeps the existing add/remove/email RPCs working with RLS enabled.
--
-- The new client expects public.search_profiles(text). Apply this migration
-- before shipping the client build that calls it.

begin;

-- 1. Drop every existing policy on the social tables. Old permissive policies
--    must not be allowed to combine with the new ones.
do $$
declare
  policy_row record;
begin
  for policy_row in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename in ('profiles', 'listening_status', 'friends')
  loop
    execute format(
      'drop policy if exists %I on public.%I',
      policy_row.policyname,
      policy_row.tablename
    );
  end loop;
end
$$;

-- Remove the helper used by an earlier version of this migration. The policies
-- below check friendship inline, so the function is no longer needed.
drop function if exists public.is_self_or_friend(text, text);

-- 2. Enable RLS and remove anonymous access.
alter table public.profiles enable row level security;
alter table public.listening_status enable row level security;
alter table public.friends enable row level security;

revoke all on table public.profiles from public;
revoke all on table public.profiles from anon;
revoke all on table public.listening_status from public;
revoke all on table public.listening_status from anon;
revoke all on table public.friends from public;
revoke all on table public.friends from anon;

-- Column-level grants survive REVOKE ALL ON TABLE.
do $$
declare
  col record;
begin
  for col in
    select table_name, column_name, grantee
    from information_schema.column_privileges
    where table_schema = 'public'
      and table_name in ('profiles', 'listening_status', 'friends')
      and grantee in ('anon', 'PUBLIC')
  loop
    if col.grantee = 'PUBLIC' then
      execute format(
        'revoke all (%I) on table public.%I from public',
        col.column_name,
        col.table_name
      );
    else
      execute format(
        'revoke all (%I) on table public.%I from %I',
        col.column_name,
        col.table_name,
        col.grantee
      );
    end if;
  end loop;
end
$$;

grant select, insert, update, delete on table public.profiles to authenticated;
grant select, insert, update, delete on table public.listening_status to authenticated;
-- Friend writes go through the SECURITY DEFINER RPCs, never through REST.
grant select on table public.friends to authenticated;
grant all on table public.profiles to service_role;
grant all on table public.listening_status to service_role;
grant all on table public.friends to service_role;

-- 3. Row policies: own row and friends only. Friendship is checked inline in
--    both directions. The friends policy itself has no subquery, so these
--    checks do not recurse.
create policy friends_select_self
  on public.friends for select to authenticated
  using (
    user_id::text = auth.uid()::text
    or friend_id::text = auth.uid()::text
  );

create policy profiles_select_self_or_friend
  on public.profiles for select to authenticated
  using (
    id::text = auth.uid()::text
    or exists (
      select 1
      from public.friends f
      where (
        f.user_id::text = auth.uid()::text
        and f.friend_id::text = profiles.id::text
      )
      or (
        f.friend_id::text = auth.uid()::text
        and f.user_id::text = profiles.id::text
      )
    )
  );

create policy profiles_insert_self
  on public.profiles for insert to authenticated
  with check (id::text = auth.uid()::text);

create policy profiles_update_self
  on public.profiles for update to authenticated
  using (id::text = auth.uid()::text)
  with check (id::text = auth.uid()::text);

create policy listening_status_select_self_or_friend
  on public.listening_status for select to authenticated
  using (
    user_id::text = auth.uid()::text
    or exists (
      select 1
      from public.friends f
      where (
        f.user_id::text = auth.uid()::text
        and f.friend_id::text = listening_status.user_id::text
      )
      or (
        f.friend_id::text = auth.uid()::text
        and f.user_id::text = listening_status.user_id::text
      )
    )
  );

create policy listening_status_insert_self
  on public.listening_status for insert to authenticated
  with check (user_id::text = auth.uid()::text);

create policy listening_status_update_self
  on public.listening_status for update to authenticated
  using (user_id::text = auth.uid()::text)
  with check (user_id::text = auth.uid()::text);

create policy listening_status_delete_self
  on public.listening_status for delete to authenticated
  using (user_id::text = auth.uid()::text);

-- 4. Username search without exposing stats, bio or links. The function only
--    returns the four fields the search UI displays.
create or replace function public.search_profiles(p_query text)
returns table (
  id text,
  username text,
  display_name text,
  avatar_url text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    p.id::text,
    p.username::text,
    p.display_name::text,
    p.avatar_url::text
  from public.profiles p
  where length(trim(coalesce(p_query, ''))) >= 2
    and strpos(lower(p.username), lower(trim(p_query))) > 0
  order by p.username
  limit 10;
$$;

revoke all on function public.search_profiles(text) from public;
revoke all on function public.search_profiles(text) from anon;
grant execute on function public.search_profiles(text)
  to authenticated, service_role;

-- 5. Strip the values older builds used to publish. The columns stay for
--    compatibility, but every new write is cleaned by the trigger. They must
--    be nullable because the new client no longer sends them.
alter table public.listening_status alter column context drop not null;
alter table public.listening_status alter column jam_code drop not null;

drop trigger if exists sanitize_listening_status on public.listening_status;

update public.listening_status
set jam_code = null,
    context = null
where jam_code is not null
   or context is not null;

create or replace function public.sanitize_listening_status()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.jam_code := null;
  new.context := null;
  new.updated_at := now();
  return new;
end;
$$;

create trigger sanitize_listening_status
before insert or update on public.listening_status
for each row execute function public.sanitize_listening_status();

-- 6. Enforce one row per friend pair. Remove exact duplicates first so the
--    unique index can be created on an existing table.
delete from public.friends a
using public.friends b
where a.ctid < b.ctid
  and a.user_id = b.user_id
  and a.friend_id = b.friend_id;

create unique index if not exists friends_user_friend_key
  on public.friends (user_id, friend_id);
create index if not exists friends_friend_id_idx
  on public.friends (friend_id);

-- 7. Keep the existing RPCs working while RLS is on. They must run as the
--    function owner because clients can no longer write friend rows directly.
do $$
declare
  fn record;
begin
  for fn in
    select
      n.nspname as schema_name,
      p.proname as function_name,
      pg_get_function_identity_arguments(p.oid) as arguments
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'add_friend_by_username',
        'remove_friend',
        'email_for_username'
      )
  loop
    execute format(
      'alter function %I.%I(%s) owner to postgres',
      fn.schema_name,
      fn.function_name,
      fn.arguments
    );
    execute format(
      'alter function %I.%I(%s) security definer',
      fn.schema_name,
      fn.function_name,
      fn.arguments
    );
    execute format(
      'alter function %I.%I(%s) set search_path = public, pg_temp',
      fn.schema_name,
      fn.function_name,
      fn.arguments
    );
    execute format(
      'revoke all on function %I.%I(%s) from public',
      fn.schema_name,
      fn.function_name,
      fn.arguments
    );
    execute format(
      'revoke all on function %I.%I(%s) from anon',
      fn.schema_name,
      fn.function_name,
      fn.arguments
    );
    if fn.function_name = 'email_for_username' then
      -- Username login happens before a session exists.
      execute format(
        'grant execute on function %I.%I(%s) to anon, authenticated, service_role',
        fn.schema_name,
        fn.function_name,
        fn.arguments
      );
    else
      execute format(
        'grant execute on function %I.%I(%s) to authenticated, service_role',
        fn.schema_name,
        fn.function_name,
        fn.arguments
      );
    end if;
  end loop;
end
$$;

notify pgrst, 'reload schema';

commit;
