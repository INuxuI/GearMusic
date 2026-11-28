import type { Session, User } from "@supabase/supabase-js";
import { useAuthStore } from "@/features/auth/store/authStore";

interface AuthState {
  session: Session | null;
  user: User | null;
  loading: boolean;
  signUp: (
    email: string,
    password: string,
    username: string,
  ) => Promise<string | null>;
  signIn: (login: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

/** The single account session for the whole app (Supabase). */
export function useAuth(): AuthState {
  const session = useAuthStore((state) => state.session);
  const loading = useAuthStore((state) => state.loading);
  const signUp = useAuthStore((state) => state.signUp);
  const signIn = useAuthStore((state) => state.signIn);
  const logout = useAuthStore((state) => state.logout);

  return {
    session,
    user: session?.user ?? null,
    loading,
    signUp,
    signIn,
    signOut: logout,
  };
}
