"use client";

import * as React from "react";
import type {
  AuthChangeEvent,
  AuthError,
  Session,
  User,
} from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { toFriendlyProfileError } from "@/lib/friendly-error";
import type { Profile } from "@/types/profile";

export interface SignUpInput {
  email: string;
  password: string;
  fullName: string;
}

export interface SignUpResult {
  error: AuthError | null;
  needsEmailConfirmation: boolean;
}

export interface SignInInput {
  email: string;
  password: string;
}

export interface AuthActionResult {
  error: AuthError | null;
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  profileError: string | null;
  isPasswordRecovery: boolean;
  refreshProfile: () => Promise<void>;
  signUp: (input: SignUpInput) => Promise<SignUpResult>;
  signIn: (input: SignInInput) => Promise<AuthActionResult>;
  signOut: () => Promise<AuthActionResult>;
  requestPasswordReset: (email: string) => Promise<AuthActionResult>;
  updatePassword: (newPassword: string) => Promise<AuthActionResult>;
}

const PROFILE_COLUMNS =
  "id, email, full_name, role, status, department, study_year, created_at, updated_at";

const AuthContext = React.createContext<AuthContextValue | undefined>(undefined);

async function fetchOwnProfile(userId: string): Promise<{
  profile: Profile | null;
  error: string | null;
}> {
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", userId)
    .single();

  if (error) {
    return {
      profile: null,
      error: toFriendlyProfileError(error, "Unable to load your campus profile."),
    };
  }

  return { profile: data as Profile, error: null };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<Session | null>(null);
  const [user, setUser] = React.useState<User | null>(null);
  const [realProfile, setRealProfile] = React.useState<Profile | null>(null);
  const [loading, setLoading] = React.useState<boolean>(true);
  const [profileError, setProfileError] = React.useState<string | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = React.useState<boolean>(false);

  const syncSeqRef = React.useRef(0);
  const loadedUserIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    let active = true;

    async function syncSession(
      event: AuthChangeEvent | "INITIAL",
      nextSession: Session | null
    ) {
      const syncId = ++syncSeqRef.current;

      if (!active) return;

      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
      } else if (event === "SIGNED_OUT") {
        setIsPasswordRecovery(false);
      }

      if (!nextSession?.user) {
        loadedUserIdRef.current = null;
        setRealProfile(null);
        setProfileError(null);
        setLoading(false);
        return;
      }

      const result = await fetchOwnProfile(nextSession.user.id);
      if (!active || syncId !== syncSeqRef.current) return;

      loadedUserIdRef.current = nextSession.user.id;
      setRealProfile(result.profile);
      setProfileError(result.error);
      setLoading(false);
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      const nextUserId = nextSession?.user?.id ?? null;
      if (nextUserId && loadedUserIdRef.current !== nextUserId) {
        setLoading(true);
      }
      queueMicrotask(() => {
        void syncSession(event, nextSession);
      });
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        syncSeqRef.current += 1;
        loadedUserIdRef.current = null;
        setSession(null);
        setUser(null);
        setRealProfile(null);
        setProfileError(null);
        setLoading(false);
        return;
      }
      void syncSession("INITIAL", data.session);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const refreshProfile = React.useCallback(async () => {
    const userId = session?.user?.id;
    if (!userId) {
      loadedUserIdRef.current = null;
      setRealProfile(null);
      setProfileError(null);
      return;
    }

    const syncId = ++syncSeqRef.current;
    const result = await fetchOwnProfile(userId);
    if (syncId !== syncSeqRef.current) return;

    loadedUserIdRef.current = userId;
    setRealProfile(result.profile);
    setProfileError(result.error);
  }, [session?.user?.id]);

  const signUp = React.useCallback(
    async ({ email, password, fullName }: SignUpInput): Promise<SignUpResult> => {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
          },
          emailRedirectTo:
            typeof window !== "undefined"
              ? `${window.location.origin}/login`
              : undefined,
        },
      });

      return {
        error,
        needsEmailConfirmation: !error && !data.session,
      };
    },
    []
  );

  const signIn = React.useCallback(
    async ({ email, password }: SignInInput): Promise<AuthActionResult> => {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      return { error };
    },
    []
  );

  const signOut = React.useCallback(async (): Promise<AuthActionResult> => {
    let { error } = await supabase.auth.signOut();
    if (error) {
      const localResult = await supabase.auth.signOut({ scope: "local" });
      if (!localResult.error) {
        error = null;
      }
    }

    if (!error) {
      syncSeqRef.current += 1;
      loadedUserIdRef.current = null;
      setSession(null);
      setUser(null);
      setRealProfile(null);
      setProfileError(null);
      setIsPasswordRecovery(false);
      setLoading(false);
    }

    return { error };
  }, []);

  const requestPasswordReset = React.useCallback(
    async (email: string): Promise<AuthActionResult> => {
      const { error } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo:
            typeof window !== "undefined"
              ? `${window.location.origin}/reset-password`
              : undefined,
        }
      );

      return { error };
    },
    []
  );

  const updatePassword = React.useCallback(
    async (newPassword: string): Promise<AuthActionResult> => {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (!error) {
        setIsPasswordRecovery(false);
      }

      return { error };
    },
    []
  );

  const profile = realProfile;

  const value = React.useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      profile,
      loading,
      profileError,
      isPasswordRecovery,
      refreshProfile,
      signUp,
      signIn,
      signOut,
      requestPasswordReset,
      updatePassword,
    }),
    [
      session,
      user,
      profile,
      loading,
      profileError,
      isPasswordRecovery,
      refreshProfile,
      signUp,
      signIn,
      signOut,
      requestPasswordReset,
      updatePassword,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = React.useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
