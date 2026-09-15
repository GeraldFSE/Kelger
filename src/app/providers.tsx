"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { ProgressProvider } from "@bprogress/next/app";

import { currentUserAction, signInAction, signOutAction, signUpAction, updateProfileAction, verifyEmailAction } from "@/app/actions/auth";
import { clearLocalAuthUser, createLocalAuthUser, hashLocalPassword, hasInsForgeConfig, normalizeAuthUser, readLocalAccountUser, readLocalAuthUser, readLocalCredential, syncPresenceProfile, writeLocalAccountUser, writeLocalAuthUser, writeLocalCredential, type AuthUser } from "@/lib/auth";
import { resetInsForgeBrowserClient } from "@/lib/insforge-browser";
import { rememberStudyUser } from "@/lib/study-environments";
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
  if (user) rememberStudyUser(user);
  if (typeof window !== "undefined" && user) {
    window.dispatchEvent(new CustomEvent("utc2704:profile-changed", { detail: { name: user.name, color: user.color, avatar: user.avatar } }));
  }
}

function AuthProvider({ children }: { children: React.ReactNode }) {
  const backendEnabled = hasInsForgeConfig();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      if (!backendEnabled) {
        const localUser = readLocalAuthUser();
        if (active) {
          setUser(localUser);
          publishPresenceProfile(localUser);
          setLoading(false);
        }
        return;
      }

      const result = await currentUserAction().catch(() => ({ user: null, error: "Could not load account." }));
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

  useEffect(() => {
    if (backendEnabled) return;
    function handleStorage(event: StorageEvent) {
      if (event.key !== "morrow:auth-user") return;
      const nextUser = readLocalAuthUser();
      setUser(nextUser);
      publishPresenceProfile(nextUser);
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [backendEnabled]);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    loading,
    backendEnabled,
    async signIn(email, password) {
      const normalizedEmail = email.trim().toLowerCase();
      if (backendEnabled) {
        const result = await signInAction(normalizedEmail, password);
        if (result.error || !result.user) return { error: result.error ?? "Sign in failed." };
        resetInsForgeBrowserClient();
        const nextUser = normalizeAuthUser(result.user, "insforge");
        if (!nextUser) return { error: "The signed-in account could not be loaded." };
        setUser(nextUser);
        publishPresenceProfile(nextUser);
        return { error: null, user: nextUser };
      }

      const accountUser = readLocalAccountUser();
      if (!accountUser) return { error: "No local account found. Create an account first." };
      if (accountUser.email.toLowerCase() !== normalizedEmail) {
        return { error: "This browser already has a different local account." };
      }
      const credential = readLocalCredential();
      const passwordHash = await hashLocalPassword(password);
      if (!credential || credential.userId !== accountUser.id || !passwordHash || credential.passwordHash !== passwordHash) {
        return { error: "Email or password is incorrect." };
      }
      const nextUser = accountUser;
      writeLocalAuthUser(nextUser);
      setUser(nextUser);
      publishPresenceProfile(nextUser);
      return { error: null, user: nextUser };
    },
    async signUp(email, password, name) {
      const nameError = getNameValidationError(name);
      if (nameError) return { error: nameError };
      if (!backendEnabled) {
        const normalizedEmail = email.trim().toLowerCase();
        const existingUser = readLocalAccountUser();
        if (existingUser && existingUser.email.toLowerCase() !== normalizedEmail) {
          return { error: "This browser already has a different local account." };
        }
        const nextUser = { ...(existingUser ?? createLocalAuthUser(normalizedEmail)), name: name.trim() };
        const passwordHash = await hashLocalPassword(password);
        if (!passwordHash) return { error: "This browser cannot securely store a local password." };
        const existingCredential = readLocalCredential();
        if (existingCredential && existingCredential.userId === nextUser.id) return { error: "A local account already exists. Sign in instead." };
        writeLocalAuthUser(nextUser);
        writeLocalAccountUser(nextUser);
        writeLocalCredential({ userId: nextUser.id, email: nextUser.email, passwordHash });
        setUser(nextUser);
        publishPresenceProfile(nextUser);
        return { error: null, user: nextUser };
      }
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
      } else {
        clearLocalAuthUser();
      }
      setUser(null);
      publishPresenceProfile(null);
      return { error: null };
    },
    async updateProfile(profile) {
      if (!user) return { error: "You must be signed in to update your profile." };
      if (backendEnabled) {
        const result = await updateProfileAction(profile);
        if (result.error) return { error: result.error };
      }
      const nextUser = { ...user, ...profile };
      if (!backendEnabled) {
        writeLocalAuthUser(nextUser);
        writeLocalAccountUser(nextUser);
      }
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
