import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Public publishable key: safe to embed in the desktop app. Data is protected
// by Row Level Security (see supabase/migrations/0001_social_security.sql).
const SUPABASE_URL = "https://ddbwpodxcdprhjftttkl.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_8Bk7xeBPDE_U9dac3Lhj_A_slhGymmj";

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }
  return client;
}

export function isSupabaseConfigured(): boolean {
  return true;
}

export function configureSupabase(): void {
  // Kept for compatibility — the configuration is now embedded.
}

export function clearSupabaseConfig(): void {
  // Kept for compatibility — nothing to clear.
}
