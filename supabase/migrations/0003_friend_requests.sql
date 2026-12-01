-- GearMusic friend requests.
--
-- Apply this file in the Supabase Dashboard -> SQL Editor for project
-- ddbwpodxcdprhjftttkl. It is safe to run more than once: the table is created
-- with IF NOT EXISTS and every function is replaced.
--
-- What it does:
--   * stores pending friend requests in public.friend_requests (visible in the
--     Table Editor: sender_id, receiver_id, created_at);
--   * add_friend_by_username now creates a request instead of a friendship;
--   * accept_friend_request creates the two accepted friendship rows and
--     removes the request; decline/cancel delete the request;
--   * friend_requests() returns the minimal profile fields for the UI;
--   * keeps direct table writes disabled: everything goes through the RPCs.

begin;

-- 1. Pending requests. A row is one direction: sender asked receiver.
create table if not exists public.friend_requests (
  id bigint generated always as identity primary key,
  sender_id text not null,
  receiver_id text not null,
  created_at timestamptz not null default now(),
  constraint friend_requests_not_self check (sender_id <> receiver_id),
  constraint friend_requests_sender_fkey
    foreign key (sender_id) references public.profiles (id) on delete cascade,
  constraint friend_requests_receiver_fkey
    foreign key (receiver_id) references public.profiles (id) on delete cascade,
  constraint friend_requests_unique unique (sender_id, receiver_id)
);

create index if not exists friend_requests_receiver_idx
  on public.friend_requests (receiver_id, created_at desc);
create index if not exists friend_requests_sender_idx
  on public.friend_requests (sender_id, created_at desc);

alter table public.friend_requests enable row level security;
revoke all on table public.friend_requests from public;
revoke all on table public.friend_requests from anon;
revoke all on table public.friend_requests from authenticated;
grant select on table public.friend_requests to authenticated;
grant all on table public.friend_requests to service_role;

drop policy if exists friend_requests_select_own on public.friend_requests;
create policy friend_requests_select_own
  on public.friend_requests for select to authenticated
  using (
    sender_id::text = auth.uid()::text
    or receiver_id::text = auth.uid()::text
  );

-- 2. Sending a request. If the other person already asked, the friendship is
--    accepted immediately. Existing friendships stay idempotent.
create or replace function public.add_friend_by_username(p_username text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_id text;
  me text := auth.uid()::text;
begin
  if me is null then return 'Not signed in'; end if;

  select id into target_id
  from public.profiles
  where lower(username) = lower(trim(p_username))
  limit 1;

  if target_id is null then return 'User not found'; end if;
  if target_id = me then return 'Cannot add yourself'; end if;

  if exists (
    select 1 from public.friends
    where (user_id = me and friend_id = target_id)
       or (user_id = target_id and friend_id = me)
  ) then
    return 'ok';
  end if;

  if exists (
    select 1 from public.friend_requests
    where sender_id = target_id and receiver_id = me
  ) then
    insert into public.friends (user_id, friend_id)
      values (me, target_id)
      on conflict do nothing;
    insert into public.friends (user_id, friend_id)
      values (target_id, me)
      on conflict do nothing;
    delete from public.friend_requests
    where (sender_id = target_id and receiver_id = me)
       or (sender_id = me and receiver_id = target_id);
    return 'ok';
  end if;

  insert into public.friend_requests (sender_id, receiver_id)
    values (me, target_id)
    on conflict (sender_id, receiver_id) do nothing;

  return 'ok';
end;
$$;

-- 3. Accepting a request creates both friendship rows.
create or replace function public.accept_friend_request(p_requester_id text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me text := auth.uid()::text;
begin
  if me is null then return 'Not signed in'; end if;
  if p_requester_id = me then return 'Cannot add yourself'; end if;

  if not exists (
    select 1 from public.friend_requests
    where sender_id = p_requester_id and receiver_id = me
  ) then
    return 'Request not found';
  end if;

  insert into public.friends (user_id, friend_id)
    values (me, p_requester_id)
    on conflict do nothing;
  insert into public.friends (user_id, friend_id)
    values (p_requester_id, me)
    on conflict do nothing;

  delete from public.friend_requests
  where (sender_id = p_requester_id and receiver_id = me)
     or (sender_id = me and receiver_id = p_requester_id);

  return 'ok';
end;
$$;

-- 4. Refusing a request, and cancelling one we sent.
create or replace function public.decline_friend_request(p_requester_id text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me text := auth.uid()::text;
begin
  if me is null then return; end if;
  delete from public.friend_requests
  where sender_id = p_requester_id and receiver_id = me;
end;
$$;

create or replace function public.cancel_friend_request(p_target_id text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me text := auth.uid()::text;
begin
  if me is null then return; end if;
  delete from public.friend_requests
  where sender_id = me and receiver_id = p_target_id;
end;
$$;

-- 5. Requests for the current user, with only the profile fields the UI shows.
create or replace function public.friend_requests()
returns table (
  id text,
  username text,
  display_name text,
  avatar_url text,
  direction text,
  created_at timestamptz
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
    p.avatar_url::text,
    case
      when r.receiver_id::text = auth.uid()::text then 'incoming'
      else 'outgoing'
    end as direction,
    r.created_at
  from public.friend_requests r
  join public.profiles p
    on p.id::text = case
      when r.receiver_id::text = auth.uid()::text then r.sender_id::text
      else r.receiver_id::text
    end
  where r.sender_id::text = auth.uid()::text
     or r.receiver_id::text = auth.uid()::text
  order by r.created_at desc;
$$;

-- 6. Owners and grants. Clients never write the table directly.
alter function public.add_friend_by_username(text) owner to postgres;
alter function public.accept_friend_request(text) owner to postgres;
alter function public.decline_friend_request(text) owner to postgres;
alter function public.cancel_friend_request(text) owner to postgres;
alter function public.friend_requests() owner to postgres;

revoke all on function public.add_friend_by_username(text) from public;
revoke all on function public.add_friend_by_username(text) from anon;
revoke all on function public.accept_friend_request(text) from public;
revoke all on function public.accept_friend_request(text) from anon;
revoke all on function public.decline_friend_request(text) from public;
revoke all on function public.decline_friend_request(text) from anon;
revoke all on function public.cancel_friend_request(text) from public;
revoke all on function public.cancel_friend_request(text) from anon;
revoke all on function public.friend_requests() from public;
revoke all on function public.friend_requests() from anon;

grant execute on function public.add_friend_by_username(text)
  to authenticated, service_role;
grant execute on function public.accept_friend_request(text)
  to authenticated, service_role;
grant execute on function public.decline_friend_request(text)
  to authenticated, service_role;
grant execute on function public.cancel_friend_request(text)
  to authenticated, service_role;
grant execute on function public.friend_requests()
  to authenticated, service_role;

-- 7. Live updates for both parties.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.friend_requests;
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
