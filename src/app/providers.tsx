"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { ProgressProvider } from "@bprogress/next/app";

import { currentUserAction, signInAction, signOutAction, signUpAction, updateProfileAction, verifyEmailAction } from "@/app/actions/auth";
import { hasInsForgeConfig, normalizeAuthUser, syncPresenceProfile, type AuthUser } from "@/lib/auth";
import { resetInsForgeBrowserClient } from "@/lib/insforge-browser";
import { getNameValidationError } from "@/lib/auth-validation";

type ProfileUpdate = Pick<AuthUser, "name" | "avatar" | "color">;
type AuthResult = { error: string | null; user?: AuthUser | null; message?: string; verificationRequired?: boolean };

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  backendEnabled: boolean;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (email: string, password: string, name: string) => Promise<AuthResult>;
  verifyEmail: (email: string, code: string) => Promise<AuthResult>;
  signOut: () => Promise<{ error: string | null }>;
  updateProfile: (profile: ProfileUpdate) => Promise<{ error: string | null; user?: AuthUser }>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function publishPresenceProfile(user: AuthUser | null) {
  syncPresenceProfile(user);
  if (typeof window !== "undefined" && user) {
    window.dispatchEvent(new CustomEvent("utc2704:profile-changed", { detail: { name: user.name, color: user.color, avatar: user.avatar } }));
  }
}

/** Shown wherever an account action is attempted without the InsForge variables. */
export const BACKEND_MISSING_ERROR = "Accounts are unavailable: this deployment has no backend configured.";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const backendEnabled = hasInsForgeConfig();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      const result = backendEnabled
        ? await currentUserAction().catch(() => ({ user: null, error: "Could not load account." }))
        : { user: null, error: BACKEND_MISSING_ERROR };
      const nextUser = !result.error ? normalizeAuthUser(result.user, "insforge") : null;
      if (active) {
        setUser(nextUser);
        publishPresenceProfile(nextUser);
        setLoading(false);
      }
    }

    void hydrate();
    return () => {
      active = false;
    };
  }, [backendEnabled]);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    loading,
    backendEnabled,
    async signIn(email, password) {
      if (!backendEnabled) return { error: BACKEND_MISSING_ERROR };
      const result = await signInAction(email.trim().toLowerCase(), password);
      if (result.error || !result.user) return { error: result.error ?? "Sign in failed." };
      resetInsForgeBrowserClient();
      const nextUser = normalizeAuthUser(result.user, "insforge");
      if (!nextUser) return { error: "The signed-in account could not be loaded." };
      setUser(nextUser);
      publishPresenceProfile(nextUser);
      return { error: null, user: nextUser };
    },
    async signUp(email, password, name) {
      const nameError = getNameValidationError(name);
      if (nameError) return { error: nameError };
      if (!backendEnabled) return { error: BACKEND_MISSING_ERROR };
      const result = await signUpAction(email.trim().toLowerCase(), password, name.trim());
      if (result.error) return { error: result.error };
      if (result.requireEmailVerification || !result.user) {
        return { error: null, verificationRequired: true, message: "Enter the six-digit code sent to your email." };
      }
      const nextUser = normalizeAuthUser(result.user, "insforge");
      if (!nextUser) return { error: "The new account could not be loaded." };
      resetInsForgeBrowserClient();
      setUser(nextUser);
      publishPresenceProfile(nextUser);
      return { error: null, user: nextUser };
    },
    async verifyEmail(email, code) {
      if (!backendEnabled) return { error: BACKEND_MISSING_ERROR };
      const result = await verifyEmailAction(email, code);
      if (result.error) return { error: result.error };
      const nextUser = normalizeAuthUser(result.user, "insforge");
      if (!nextUser) return { error: "Verification could not finish. Try signing in again." };
      resetInsForgeBrowserClient();
      setUser(nextUser);
      publishPresenceProfile(nextUser);
      return { error: null, user: nextUser };
    },
    async signOut() {
      if (backendEnabled) {
        const result = await signOutAction();
        if (result.error) return result;
        resetInsForgeBrowserClient();
      }
      setUser(null);
      publishPresenceProfile(null);
      return { error: null };
    },
    async updateProfile(profile) {
      if (!user) return { error: "You must be signed in to update your profile." };
      const result = await updateProfileAction(profile);
      if (result.error) return { error: result.error };
      const nextUser = { ...user, ...profile };
      setUser(nextUser);
      publishPresenceProfile(nextUser);
      return { error: null, user: nextUser };
    },
  }), [backendEnabled, loading, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ProgressProvider
      color="#111111"
      height="2px"
      options={{ showSpinner: false }}
      delay={100}
      stopDelay={0}
    >
      <AuthProvider>{children}</AuthProvider>
    </ProgressProvider>
  );
}
