# Supabase

The social features use the Supabase project `ddbwpodxcdprhjftttkl`.

## Apply the security migration

The policies are not applied automatically. A project owner must run the SQL in the
Supabase Dashboard:

1. Open the project, then **SQL Editor**.
2. Paste the contents of `migrations/0001_social_security.sql`.
3. Run it once. The script is idempotent and can be run again after a review.
4. Wait for PostgREST to reload its schema (the script sends
   `notify pgrst, 'reload schema'`).

The client build that uses `public.search_profiles(text)` must not be shipped before this
migration is applied; username search will fail otherwise.

## Apply the hardening migration

`migrations/0002_security_hardening.sql` must be applied after `0001`:

1. Open the project, then **SQL Editor**.
2. Paste the contents of `migrations/0002_security_hardening.sql`.
3. Run it once. The script is idempotent.

It adds the rate-limited `login_email(text)` RPC (10 attempts per username and 30 per IP
per minute, with hashed IPs kept for one hour), revokes anonymous access to
`email_for_username`, and recreates the foreign keys with `ON DELETE CASCADE` so deleting
an auth user also removes the profile, live status and friend rows.

Ship the client build that calls `login_email(text)` together with this migration. Builds
that still call `email_for_username` anonymously lose username login (email login keeps
working).

## Apply the friend requests migration

`migrations/0003_friend_requests.sql` must be applied after `0002`:

1. Open the project, then **SQL Editor**.
2. Paste the contents of `migrations/0003_friend_requests.sql`.
3. Run it once. The script is idempotent.

It adds `public.friend_requests`, visible in the Table Editor (`sender_id`, `receiver_id`,
`created_at`). `add_friend_by_username(text)` now creates a pending request instead of an
immediate friendship. The recipient accepts or declines with `accept_friend_request(text)`
and `decline_friend_request(text)`; the sender can cancel with `cancel_friend_request(text)`.
`friend_requests()` returns the minimal profile fields for the UI, and the table is added to
the realtime publication.

## Apply the realtime sync migration

`migrations/0004_realtime_sync.sql` must be applied after `0003`:

1. Open the project, then **SQL Editor**.
2. Paste the contents of `migrations/0004_realtime_sync.sql`.
3. Run it once. The script is idempotent.

It adds `public.friends` to the realtime publication so the Friends page and the Social
panel update together when a friendship is accepted or removed. It also closes the legacy
`public.user_stats` table, which the current client no longer reads or writes: anonymous
and signed-in grants and its permissive policies are removed.

## Apply the unique usernames migration

`migrations/0005_unique_usernames.sql` must be applied after `0004`:

1. Open the project, then **SQL Editor**.
2. Paste the contents of `migrations/0005_unique_usernames.sql`.
3. Run it once. The script is idempotent and stops if existing profiles have missing or
   duplicate usernames.

It makes `lower(username)` unique, requires a username on every profile, adds
`username_available(text)` for the signup form, and fixes `handle_new_user()` so the
`display_name` sent at signup is kept. The unique index is the final guard: if two people
submit the same name at the same time, one signup fails and the client reports that the
name is taken. Apply this migration before shipping a client that calls
`username_available`.

## What the migration changes

- Enables RLS on `profiles`, `listening_status` and `friends`.
- Revokes all privileges from `anon` and `public`.
- Lets a signed-in user read only their own row and their friends' rows.
- Replaces the old anonymous-readable search with `search_profiles(text)`, which returns
  only id, username, display name and avatar.
- Clears `jam_code` and `context`, then strips them and forces `updated_at = now()` on every
  new `listening_status` write.
- Adds a unique index on `friends(user_id, friend_id)` after removing exact duplicates.
- Makes `lower(username)` unique, requires a trimmed non-blank username, and adds
  `username_available(text)` for the signup form. `handle_new_user()` now keeps the
  `display_name` sent at signup instead of copying the username.
- Keeps the existing `add_friend_by_username`, `remove_friend` and `email_for_username`
  RPCs executable as `SECURITY DEFINER` owned by `postgres`. Only `email_for_username` is
  callable by `anon` (needed for username login); the friend RPCs are signed-in only.
- Username search is a plain substring match, so underscores and `%` are treated literally.

## Verify

With the publishable key, an anonymous request must be rejected:

```sh
curl -i "https://ddbwpodxcdprhjftttkl.supabase.co/rest/v1/profiles?select=id&limit=1" \
  -H "apikey: <publishable-key>"
```

Expected: `401` with `permission denied for table profiles`. Same for `listening_status`,
`friends`, `friend_requests`, `search_profiles`, `add_friend_by_username`, `remove_friend`,
`accept_friend_request`, `decline_friend_request`, `cancel_friend_request` and
`friend_requests()`. `login_email` and `username_available` still answer because they run
before login.

Then sign in with two test accounts:

1. Account A adds account B by username: B sees a pending request in `friend_requests` and,
   with the app open, in the Social panel without reloading.
2. B accepts: both accounts see each other as friends and can read profiles, stats and live
   status. A's Friends page and Social panel both show the new friend immediately.
3. B declines another request: no friendship row is created, and the sender's pending request
   disappears.
4. A removes B: the friendship disappears from both views without a restart.
5. A third account C cannot read A's stats or live status.
6. Username search still finds A from C, but only returns the four search fields.

## Known limits

- Username login goes through `login_email(text)`, which is rate-limited (10 attempts per
  username and 30 per IP per minute). `email_for_username` is only callable by
  `service_role` now.
- Deleting an auth user cascades to `profiles.auth_id`, then to `profiles`, then to
  `listening_status` and `friends`. `profiles.id` stays text; `auth_id` is a generated
  uuid copy used only for the foreign key.
- Signup must create the `profiles` row through a `SECURITY DEFINER` trigger (the standard
  Supabase `handle_new_user` pattern). The client does not insert that row itself.
- The privacy flags in the client (`is_public`, `show_activity`, `show_history`,
  `show_liked_tracks`, `participate_leaderboards`) are not stored in the current table and
  are not exposed in the UI. Social data is friends-only.
- The migration assumes the existing tables are in `public`. It compares ids as text, so
  it works whether they are stored as `uuid` or `text`, as long as they match
  `auth.uid()`. Review the SQL before running it on a different project.
