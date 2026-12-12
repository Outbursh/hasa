"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { usePathname, useRouter } from "next/navigation";
import { supabase, friendlyError } from "./supabase";
import type { Profile } from "./types";

interface AuthState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  profileError: string | null;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null);
      return;
    }
    // Creates the Hasa profile on first sign-in (a Chainage admin becomes a Hasa admin).
    // Google sign-in fires two auth events at once, so two calls can race to create the profile.
    // The loser gets a duplicate-key error; by then the row exists, so one retry returns it.
    let { data, error } = await supabase().rpc("hasa_ensure_profile");
    if (error && (error.code === "23505" || /duplicate key/i.test(error.message))) {
      ({ data, error } = await supabase().rpc("hasa_ensure_profile"));
    }
    if (error) {
      setProfileError(friendlyError(error));
      setProfile(null);
    } else {
      setProfileError(null);
      setProfile(data as Profile);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const sb = supabase();
    sb.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await loadProfile(data.session);
      if (active) setLoading(false);
    });
    const { data: sub } = sb.auth.onAuthStateChange((event, s) => {
      setSession(s);
      // Defer the RPC so it doesn't run inside the auth callback (supabase-js lock).
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        setTimeout(() => {
          loadProfile(s);
        }, 0);
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const refreshProfile = useCallback(async () => {
    await loadProfile(session);
  }, [loadProfile, session]);

  const signOut = useCallback(async () => {
    await supabase().auth.signOut();
    setSession(null);
    setProfile(null);
  }, []);

  return (
    <AuthContext.Provider value={{ loading, session, profile, profileError, refreshProfile, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** Renders children only for signed-in users with a loaded profile; otherwise sends them to sign in. */
export function RequireAuth({ children, role }: { children: ReactNode; role?: "teacher" | "admin" }) {
  const { loading, session, profile, profileError } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !session) {
      const here = typeof window !== "undefined" ? window.location.pathname + window.location.search : pathname;
      router.replace(`/login?next=${encodeURIComponent(here)}`);
    }
  }, [loading, session, router, pathname]);

  if (loading || (session && !profile && !profileError)) return <div className="center-note">Loading…</div>;
  if (!session) return <div className="center-note">Redirecting to sign in…</div>;
  if (profileError) return <div className="center-note error">Couldn&apos;t load your account: {profileError}</div>;
  if (role === "admin" && profile?.platform_role !== "admin")
    return <div className="center-note">This page is for administrators only.</div>;
  if (role === "teacher" && profile?.platform_role === "student")
    return <div className="center-note">This page is for teachers only.</div>;
  return <>{children}</>;
}
