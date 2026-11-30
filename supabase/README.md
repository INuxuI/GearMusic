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

## What the migration changes

- Enables RLS on `profiles`, `listening_status` and `friends`.
- Revokes all privileges from `anon` and `public`.
- Lets a signed-in user read only their own row and their friends' rows.
- Replaces the old anonymous-readable search with `search_profiles(text)`, which returns
  only id, username, display name and avatar.
- Clears `jam_code` and `context`, then strips them and forces `updated_at = now()` on every
  new `listening_status` write.
- Adds a unique index on `friends(user_id, friend_id)` after removing exact duplicates.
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
`friends`, `search_profiles`, `add_friend_by_username` and `remove_friend`.
`email_for_username` still answers because it runs before login.

Then sign in with two test accounts:

1. Account A adds account B as a friend.
2. B can read A's profile, stats and live status.
3. A third account C cannot read A's stats or live status.
4. Username search still finds A from C, but only returns the four search fields.

## Known limits

- `email_for_username` must stay callable before login so username login works. It returns
  the email for an exact username; rate-limit it at the edge or replace it with a
  server-side login flow if email enumeration becomes a concern.
- Signup must create the `profiles` row through a `SECURITY DEFINER` trigger (the standard
  Supabase `handle_new_user` pattern). The client does not insert that row itself.
- The privacy flags in the client (`is_public`, `show_activity`, `show_history`,
  `show_liked_tracks`, `participate_leaderboards`) are not stored in the current table and
  are not exposed in the UI. Social data is friends-only.
- The migration assumes the existing tables are in `public`. It compares ids as text, so
  it works whether they are stored as `uuid` or `text`, as long as they match
  `auth.uid()`. Review the SQL before running it on a different project.
