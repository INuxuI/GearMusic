-- GearMusic unique usernames.
--
-- Apply this file in the Supabase Dashboard -> SQL Editor for project
-- ddbwpodxcdprhjftttkl, after 0001, 0002, 0003 and 0004. It is idempotent.
--
-- What it does:
--   * trims usernames and requires one on every profile;
--   * makes lower(username) unique so login_email() and
--     add_friend_by_username() can never pick the wrong account when two
--     profiles share a name;
--   * adds username_available(text) so the client checks a name before
--     creating the auth user (the unique index still closes the race);
--   * fixes handle_new_user() so display_name comes from signup metadata
--     instead of being overwritten with the username.

begin;

-- 1. Normalize existing rows. The migration refuses to continue if two
--    profiles already share a name: clean those up first.
update public.profiles
set username = btrim(username)
where username is not null
  and username <> btrim(username);

do $$
begin
  if exists (
    select 1
    from public.profiles
    where username is null or btrim(username) = ''
  ) then
    raise exception
      '0005: some profiles have no username; fix them before applying';
  end if;

  if exists (
    select 1
    from public.profiles
    group by lower(username)
    having count(*) > 1
  ) then
    raise exception
      '0005: duplicate usernames exist; fix them before applying';
  end if;
end
$$;

-- 2. One name per account, case-insensitive like the lookups.
drop index if exists public.profiles_username_lower_idx;
create unique index if not exists profiles_username_lower_idx
  on public.profiles (lower(username));

alter table public.profiles
  alter column username set not null;

-- No leading/trailing spaces and no blank names: the RPCs compare trimmed
-- input, so an untrimmed row would be unreachable.
alter table public.profiles
  drop constraint if exists profiles_username_normalized;
alter table public.profiles
  add constraint profiles_username_normalized
  check (username = btrim(username) and username <> '');

-- 3. Pre-signup check used by the client. Available to anon because the user
--    has no session yet. Returns false for blank input.
create or replace function public.username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_username is null or btrim(p_username) = '' then false
    else not exists (
      select 1
      from public.profiles
      where lower(username) = lower(btrim(p_username))
    )
  end;
$$;

alter function public.username_available(text) owner to postgres;
revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text)
  to anon, authenticated, service_role;

-- 4. New accounts keep both their username and their display name. Blank
--    metadata falls back to the email prefix and never stores an empty name.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_username text;
begin
  v_username := btrim(coalesce(new.raw_user_meta_data->>'username', ''));
  if v_username = '' then
    v_username := split_part(new.email, '@', 1);
  end if;

  insert into public.profiles (id, username, display_name, top_artists)
  values (
    new.id::text,
    v_username,
    coalesce(
      nullif(btrim(new.raw_user_meta_data->>'display_name'), ''),
      v_username
    ),
    '{}'::text[]
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

alter function public.handle_new_user() owner to postgres;
revoke all on function public.handle_new_user() from public;

notify pgrst, 'reload schema';

commit;
