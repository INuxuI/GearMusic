import { create } from "zustand";
import type { Session, User as SupabaseUser } from "@supabase/supabase-js";
import { ApiError } from "@/shared/api/api";
import { HumanCheckCancelledError } from "@/shared/api/humanCheck";
import {
  registerSignOutTask,
  runSignOutTasks,
} from "@/shared/api/signOutTasks";
import type { AuthUser, PublicUser } from "@/shared/contracts/auth";
import type { UpdateProfileInput } from "@/shared/contracts/users";
import { getSupabase } from "@/features/social/supabase";
import { rehydrateAccountData } from "@/features/social/accountData";
import { clearAccountData } from "@/features/social/accountScope";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import { playerEngine } from "@/features/player/engine/playerEngine";
import { queryCache } from "@/shared/cache/queryCache";
import {
  clearPersistedScreenCache,
  clearScreenCache,
} from "@/shared/cache/screenCache";
import { useSearchHistoryStore } from "@/features/search/store/searchHistoryStore";
import { signOutYoutube } from "@/shared/youtube/auth/youtubeAuthSession";
import { prefersSignOutWithGearMusic } from "@/shared/youtube/auth/youtubePreferences";

export type AuthStatus = "initializing" | "authenticated" | "anonymous";

export type AuthState = {
  status: AuthStatus;
  user: AuthUser | null;
  session: Session | null;
  loading: boolean;
  initialize: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    username: string,
    displayName: string,
  ) => Promise<void>;
  signIn: (login: string, password: string) => Promise<string | null>;
  signUp: (
    email: string,
    password: string,
    username: string,
  ) => Promise<string | null>;
  updateProfile: (patch: UpdateProfileInput) => Promise<PublicUser>;
  logout: () => Promise<void>;
};

type ProfileRow = {
  id?: string;
  username?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  bio?: string | null;
  is_public?: boolean | null;
  show_activity?: boolean | null;
  show_history?: boolean | null;
  show_liked_tracks?: boolean | null;
  participate_leaderboards?: boolean | null;
};

function accountName(user: SupabaseUser, profile?: ProfileRow | null): string {
  return (
    profile?.display_name?.trim() ||
    profile?.username?.trim() ||
    (user.user_metadata?.display_name as string | undefined)?.trim() ||
    (user.user_metadata?.username as string | undefined)?.trim() ||
    user.email?.split("@")[0] ||
    "GearMusic"
  );
}

function mapUser(user: SupabaseUser, profile?: ProfileRow | null): AuthUser {
  const name = accountName(user, profile);
  return {
    id: user.id,
    email: user.email,
    username:
      profile?.username ??
      (user.user_metadata?.username as string | undefined) ??
      user.email?.split("@")[0] ??
      null,
    displayName: name,
    avatarUrl:
      profile?.avatar_url ??
      (user.user_metadata?.avatar_url as string | undefined) ??
      null,
    bio: profile?.bio ?? "",
    isPublic: profile?.is_public ?? true,
    showActivity: profile?.show_activity ?? true,
    showHistory: profile?.show_history ?? true,
    showLikedTracks: profile?.show_liked_tracks ?? true,
    participateLeaderboards: profile?.participate_leaderboards ?? true,
  };
}

async function fetchProfile(userId: string): Promise<ProfileRow | null> {
  try {
    const { data, error } = await getSupabase()
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    if (error) return null;
    return (data as ProfileRow | null) ?? null;
  } catch {
    return null;
  }
}

let initialized = false;
let listenerStarted = false;
let accountGeneration = 0;
let lastAccountId: string | null = null;

function dispatchAuthChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("auth:changed"));
  }
}

async function applySession(session: Session | null): Promise<void> {
  const generation = ++accountGeneration;

  // Realtime channels evaluate RLS with the JWT. Set it explicitly so a fresh
  // signup or a restored session never subscribes with the anon role.
  getSupabase().realtime.setAuth(session?.access_token);

  if (!session) {
    lastAccountId = null;
    await rehydrateAccountData();
    if (generation !== accountGeneration) return;
    useAuthStore.setState({
      status: "anonymous",
      user: null,
      session: null,
      loading: false,
    });
    dispatchAuthChanged();
    return;
  }

  const accountChanged = lastAccountId !== session.user.id;
  if (accountChanged) {
    lastAccountId = session.user.id;
    // Load this account's local data before exposing the session to the UI.
    await rehydrateAccountData();
    if (generation !== accountGeneration) return;
  }

  const baseUser = mapUser(session.user);
  useLocalProfile.getState().setNickname(accountName(session.user));
  useAuthStore.setState({
    status: "authenticated",
    user: baseUser,
    session,
    loading: false,
  });

  // The profile row carries the public identity (pseudo, avatar, bio).
  const profile = await fetchProfile(session.user.id);
  if (generation !== accountGeneration) return;

  if (profile) {
    const mapped = mapUser(session.user, profile);
    useAuthStore.setState({ user: mapped });
    useLocalProfile.getState().setNickname(accountName(session.user, profile));
  }

  dispatchAuthChanged();
}

function startAuthListener(): void {
  if (listenerStarted) return;
  listenerStarted = true;
  getSupabase().auth.onAuthStateChange((_event, session) => {
    // Supabase recommends not awaiting its own calls inside this callback.
    setTimeout(() => {
      void applySession(session);
    }, 0);
  });
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: "initializing",
  user: null,
  session: null,
  loading: true,

  initialize: async () => {
    if (initialized) return;
    initialized = true;
    startAuthListener();
    try {
      const { data } = await getSupabase().auth.getSession();
      await applySession(data.session ?? null);
    } catch {
      set({
        status: "anonymous",
        user: null,
        session: null,
        loading: false,
      });
    }
  },

  login: async (emailOrUsername, password) => {
    const supabase = getSupabase();
    let email = emailOrUsername.trim();
    if (!email.includes("@")) {
      const { data, error } = await supabase.rpc("login_email", {
        p_username: email,
      });
      if (error || !data) throw new Error("Pseudo introuvable");
      email = data as string;
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    if (data.session) await applySession(data.session);
  },

  register: async (email, password, username, displayName) => {
    const supabase = getSupabase();
    const trimmedUsername = username.trim();
    if (!trimmedUsername) throw new Error("INVALID_USERNAME");

    // Usernames are unique in the database; check before creating the auth
    // user so the user gets a clear message instead of a trigger failure.
    const { data: available, error: availabilityError } = await supabase.rpc(
      "username_available",
      { p_username: trimmedUsername },
    );
    if (availabilityError) throw availabilityError;
    if (available === false) throw new Error("USERNAME_TAKEN");

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          username: trimmedUsername,
          display_name: displayName.trim() || trimmedUsername,
        },
      },
    });
    if (error) {
      // A concurrent signup may have taken the name after the check. The
      // unique index aborts that transaction; report it as a taken username.
      const message = error.message.toLowerCase();
      if (message.includes("database error") || message.includes("duplicate")) {
        const { data: stillAvailable } = await supabase.rpc(
          "username_available",
          { p_username: trimmedUsername },
        );
        if (stillAvailable === false) throw new Error("USERNAME_TAKEN");
      }
      throw error;
    }
    if (data.user?.id) clearAccountData(data.user.id);
    if (data.session) {
      await applySession(data.session);
    } else {
      throw new Error(
        "Vérifie ton email pour confirmer ton compte, puis connecte-toi.",
      );
    }
  },

  signIn: async (login, password) => {
    try {
      await get().login(login, password);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  },

  signUp: async (email, password, username) => {
    try {
      await get().register(email, password, username, username);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  },

  updateProfile: async (patch) => {
    const current = get().user;
    if (!current) throw new Error("Not signed in");

    const row: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.username !== undefined) row.username = patch.username;
    if (patch.displayName !== undefined) row.display_name = patch.displayName;
    if (patch.avatarUrl !== undefined) row.avatar_url = patch.avatarUrl;
    if (patch.bio !== undefined) row.bio = patch.bio;
    if (patch.isPublic !== undefined) row.is_public = patch.isPublic;
    if (patch.showActivity !== undefined)
      row.show_activity = patch.showActivity;
    if (patch.showHistory !== undefined) row.show_history = patch.showHistory;
    if (patch.showLikedTracks !== undefined)
      row.show_liked_tracks = patch.showLikedTracks;
    if (patch.participateLeaderboards !== undefined)
      row.participate_leaderboards = patch.participateLeaderboards;

    const { error } = await getSupabase()
      .from("profiles")
      .update(row)
      .eq("id", current.id);
    if (error) throw error;

    const updated: AuthUser = { ...current, ...patch };
    set({ user: updated });
    return updated;
  },

  logout: async () => {
    await clearPlayback();
    try {
      window.gearmusicElectron?.closeOverlay?.();
      window.gearmusicElectron?.sendOverlayAction?.({ type: "closeOverlay" });
    } catch {}
    if (
      typeof window !== "undefined" &&
      window.location.hash.includes("/player")
    ) {
      window.location.hash = "#/";
    }

    const currentUser = get().user;
    if (currentUser) {
      try {
        await getSupabase()
          .from("listening_status")
          .delete()
          .eq("user_id", currentUser.id);
      } catch {
        // Best effort: never block sign-out on a network failure.
      }
    }

    await getSupabase().auth.signOut();

    if (prefersSignOutWithGearMusic()) void signOutYoutube().catch(() => {});
    queryCache.clear();
    clearScreenCache();
    clearPersistedScreenCache();
    useSearchHistoryStore.getState().clearHistory();
    await runSignOutTasks(SIGN_OUT_TASKS_TIMEOUT_MS);

    lastAccountId = null;
    await rehydrateAccountData();
    // Signing out returns to the account gate instead of silently dropping into
    // a stale local profile.
    useLocalProfile.getState().setNickname("");
    set({ status: "anonymous", user: null, session: null, loading: false });
    dispatchAuthChanged();
  },
}));

const PLAYBACK_CLEAR_TIMEOUT_MS = 3_000;
const SIGN_OUT_TASKS_TIMEOUT_MS = 10_000;

async function clearPlayback(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, PLAYBACK_CLEAR_TIMEOUT_MS);
  });
  try {
    await Promise.race([playerEngine.stopAndClear().catch(() => {}), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

useAuthStore.subscribe((state, previous) => {
  if (state.status === "anonymous" && previous.status !== "anonymous") {
    void clearPlayback();
  }
});

export function initAuth(): void {
  void useAuthStore.getState().initialize();
}

export function getAuthErrorCode(error: unknown): string {
  if (error instanceof HumanCheckCancelledError) return "human_check_cancelled";
  if (error instanceof ApiError) {
    if (error.status === 0) return "server_unavailable";
    if (error.status >= 500) return "server_error";
    if (error.code === "INVALID_CREDENTIALS") return "invalid_credentials";
    if (error.code === "EMAIL_ALREADY_USED") return "email_already_used";
    if (error.code === "USERNAME_TAKEN") return "username_taken";
    if (error.code === "INVALID_USERNAME") return "invalid_username";
    if (error.code === "INVALID_INPUT") return "invalid_input";
    if (error.code?.startsWith("TURNSTILE_")) return "human_check_failed";
    return "unknown_error";
  }
  const text = error instanceof Error ? error.message.toLowerCase() : "";
  if (text.includes("invalid login") || text.includes("invalid credentials"))
    return "invalid_credentials";
  if (text.includes("username_taken")) return "username_taken";
  if (text.includes("invalid_username")) return "invalid_username";
  if (text.includes("already registered") || text.includes("already in use"))
    return "email_already_used";
  if (text.includes("email not confirmed")) return "email_not_confirmed";
  if (text.includes("rate limit") || text.includes("too many"))
    return "rate_limit";
  if (text.includes("failed to fetch") || text.includes("network"))
    return "server_unavailable";
  return "unknown_error";
}

export function authErrorMessage(error: unknown): string {
  const code = getAuthErrorCode(error);
  if (code === "invalid_credentials")
    return "Email, pseudo ou mot de passe incorrect.";
  if (code === "email_already_used") return "Cet email est déjà utilisé.";
  if (code === "username_taken") return "Ce pseudo est déjà pris.";
  if (code === "invalid_username") return "Choisis un pseudo valide.";
  if (code === "email_not_confirmed")
    return "Confirme ton email avant de te connecter.";
  if (code === "rate_limit")
    return "Trop de tentatives. Réessaie dans quelques instants.";
  if (code === "server_unavailable") return "Impossible de joindre le serveur.";
  return error instanceof Error
    ? error.message
    : "Une erreur est survenue. Réessaie.";
}

// Kept for compatibility with features that used to register cleanup tasks.
export { registerSignOutTask };
