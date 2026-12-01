-- GearMusic realtime sync and legacy stats lockdown.
--
-- Apply this file in the Supabase Dashboard -> SQL Editor for project
-- ddbwpodxcdprhjftttkl, after 0001, 0002 and 0003. It is idempotent.
--
-- What it does:
--   * adds public.friends to the realtime publication so both the Friends page
--     and the Social panel refresh when a friendship is added or removed;
--   * closes public.user_stats, the legacy stats table that the current client
--     no longer reads or writes. It still had anon grants and public policies.

begin;

-- 1. Friend rows must reach both clients live. INSERT/UPDATE events are
--    filtered by the friends SELECT policy; DELETE events only carry the
--    primary key (user_id, friend_id), which is enough for the client to
--    refetch its own list.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.friends;
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end if;
end
$$;

-- 2. user_stats was replaced by profiles.stats. Keep the table for a possible
--    migration later, but remove all client access and its permissive policies.
drop policy if exists "public read user stats" on public.user_stats;
drop policy if exists "own write user stats" on public.user_stats;
revoke all on table public.user_stats from anon;
revoke all on table public.user_stats from authenticated;
grant all on table public.user_stats to service_role;

notify pgrst, 'reload schema';

commit;
