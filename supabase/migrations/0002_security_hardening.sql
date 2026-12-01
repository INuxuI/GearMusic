-- GearMusic security hardening.
--
-- Apply after 0001_social_security.sql in the Supabase Dashboard -> SQL Editor.
-- It is safe to run more than once.
--
-- What it does:
--   * rate-limits username login and stops anonymous email enumeration;
--   * removes orphan social rows and cascades auth-user deletion;
--   * adds the case-insensitive username index used by login.

begin;

-- 1. Rate-limited username login.
--
-- email_for_username() answered any anonymous caller, so anyone could map a
-- username to its email address. The client now calls login_email(), which
-- returns the same email for real logins but caps attempts per username and
-- per IP. email_for_username() stays available to signed-in callers only.

create table if not exists public.login_attempts (
  id bigint generated always as identity primary key,
  username text not null,
  ip_hash text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists login_attempts_username_idx
  on public.login_attempts (username, created_at desc);
create index if not exists login_attempts_ip_idx
  on public.login_attempts (ip_hash, created_at desc);
create index if not exists login_attempts_created_idx
  on public.login_attempts (created_at);

alter table public.login_attempts enable row level security;
revoke all on table public.login_attempts from public;
revoke all on table public.login_attempts from anon;
revoke all on table public.login_attempts from authenticated;
grant all on table public.login_attempts to service_role;

create index if not exists profiles_username_lower_idx
  on public.profiles (lower(username));

create or replace function public.login_email(p_username text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_username text := lower(trim(coalesce(p_username, '')));
  v_ip_hash text := '';
  v_headers jsonb;
  v_email text;
begin
  if v_username = '' then
    return null;
  end if;

  -- Hash the caller IP: enough to rate-limit, no raw address stored.
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
    v_ip_hash := coalesce(
      md5(trim(split_part(v_headers->>'x-forwarded-for', ',', 1))),
      ''
    );
  exception when others then
    v_ip_hash := '';
  end;

  if v_ip_hash = md5('') then
    v_ip_hash := '';
  end if;

  -- Keep the table tiny: the windows below only look one minute back.
  delete from public.login_attempts where created_at < now() - interval '1 hour';

  if v_ip_hash <> '' and (
    select count(*)
    from public.login_attempts
    where ip_hash = v_ip_hash
      and created_at > now() - interval '1 minute'
  ) >= 30 then
    return null;
  end if;

  if (
    select count(*)
    from public.login_attempts
    where username = v_username
      and created_at > now() - interval '1 minute'
  ) >= 10 then
    return null;
  end if;

  insert into public.login_attempts (username, ip_hash)
  values (v_username, v_ip_hash);

  select u.email::text into v_email
  from public.profiles p
  join auth.users u on u.id::text = p.id::text
  where lower(p.username) = v_username
  limit 1;

  return v_email;
end;
$$;

revoke all on function public.login_email(text) from public;
alter function public.login_email(text) owner to postgres;
grant execute on function public.login_email(text)
  to anon, authenticated, service_role;

-- The old RPC must not answer clients anymore. Revoke every overload without
-- assuming its argument or return type; only service_role keeps access.
do $$
declare
  fn record;
begin
  for fn in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'email_for_username'
  loop
    execute format('revoke all on function %s from public', fn.signature);
    execute format('revoke all on function %s from anon', fn.signature);
    execute format(
      'revoke all on function %s from authenticated',
      fn.signature
    );
    execute format(
      'grant execute on function %s to service_role',
      fn.signature
    );
  end loop;
end
$$;

-- 2. Account deletion cascade.
--
-- Deleting an auth user used to leave profiles, listening_status and friends
-- rows behind. Clean the orphans that already exist, then recreate the foreign
-- keys with ON DELETE CASCADE.

delete from public.friends f
where not exists (
    select 1 from public.profiles p where p.id::text = f.user_id::text
  )
  or not exists (
    select 1 from public.profiles p where p.id::text = f.friend_id::text
  );

delete from public.listening_status s
where not exists (
  select 1 from public.profiles p where p.id::text = s.user_id::text
);

-- Drop the foreign keys we are about to recreate, whatever their names.
do $$
declare
  fk record;
begin
  for fk in
    select c.conname, c.conrelid::regclass::text as table_name
    from pg_constraint c
    where c.contype = 'f'
      and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
      and c.conrelid in (
        'public.profiles'::regclass,
        'public.listening_status'::regclass,
        'public.friends'::regclass
      )
  loop
    execute format(
      'alter table %s drop constraint %I',
      fk.table_name,
      fk.conname
    );
  end loop;
end
$$;

-- Child tables cascade from profiles. Their rows are already consistent, so
-- the constraints can be validated immediately.
do $$
declare
  profiles_id_type oid;
  user_id_type oid;
  friend_id_type oid;
begin
  select atttypid into profiles_id_type
  from pg_attribute
  where attrelid = 'public.profiles'::regclass
    and attname = 'id'
    and not attisdropped;

  select atttypid into user_id_type
  from pg_attribute
  where attrelid = 'public.listening_status'::regclass
    and attname = 'user_id'
    and not attisdropped;

  if profiles_id_type = user_id_type then
    alter table public.listening_status
      add constraint listening_status_user_id_fkey
      foreign key (user_id) references public.profiles (id) on delete cascade;
  else
    raise notice 'listening_status.user_id type differs from profiles.id; cascade skipped';
  end if;

  select atttypid into user_id_type
  from pg_attribute
  where attrelid = 'public.friends'::regclass
    and attname = 'user_id'
    and not attisdropped;

  select atttypid into friend_id_type
  from pg_attribute
  where attrelid = 'public.friends'::regclass
    and attname = 'friend_id'
    and not attisdropped;

  if profiles_id_type = user_id_type then
    alter table public.friends
      add constraint friends_user_id_fkey
      foreign key (user_id) references public.profiles (id) on delete cascade;
  else
    raise notice 'friends.user_id type differs from profiles.id; cascade skipped';
  end if;

  if profiles_id_type = friend_id_type then
    alter table public.friends
      add constraint friends_friend_id_fkey
      foreign key (friend_id) references public.profiles (id) on delete cascade;
  else
    raise notice 'friends.friend_id type differs from profiles.id; cascade skipped';
  end if;
end
$$;

-- Profiles cascade from auth.users. profiles.id is text while auth.users.id is
-- uuid, so a direct foreign key is impossible. auth_id is a generated uuid copy
-- of id; it is immutable, unique and lets the foreign key cascade.
alter table public.profiles
  add column if not exists auth_id uuid generated always as (id::uuid) stored;

create unique index if not exists profiles_auth_id_key
  on public.profiles (auth_id);

do $$
declare
  auth_id_type oid;
  auth_user_id_type oid;
begin
  select atttypid into auth_id_type
  from pg_attribute
  where attrelid = 'public.profiles'::regclass
    and attname = 'auth_id'
    and not attisdropped;

  select atttypid into auth_user_id_type
  from pg_attribute
  where attrelid = 'auth.users'::regclass
    and attname = 'id'
    and not attisdropped;

  if auth_id_type <> auth_user_id_type then
    raise notice 'profiles.auth_id and auth.users.id have different types; cascade from auth.users skipped';
  else
    alter table public.profiles
      add constraint profiles_auth_id_fkey
      foreign key (auth_id) references auth.users (id) on delete cascade not valid;

    begin
      alter table public.profiles validate constraint profiles_auth_id_fkey;
    exception when others then
      raise notice 'profiles_auth_id_fkey left NOT VALID: %', sqlerrm;
    end;
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
