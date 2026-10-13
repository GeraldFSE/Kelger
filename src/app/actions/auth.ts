"use server";

import { cookies } from "next/headers";
import { createAuthActions, createServerClient } from "@insforge/sdk/ssr";

import { getNameValidationError, getPasswordValidationError, isValidEmail } from "@/lib/auth-validation";
import { defaultPresenceAvatar, presenceAvatars } from "@/lib/presence";

type AuthActionUser = {
  id: string;
  email: string;
  profile: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
};

type ProfileInput = {
  name: string;
  avatar: string;
  color: string;
};

function publicUser(user: unknown): AuthActionUser | null {
  if (!user || typeof user !== "object") return null;
  const value = user as { id?: unknown; email?: unknown; name?: unknown; profile?: unknown; metadata?: unknown };
  if (typeof value.id !== "string" || typeof value.email !== "string") return null;
  const profile = value.profile && typeof value.profile === "object" ? { ...value.profile as Record<string, unknown> } : {};
  if (typeof profile.name !== "string" && typeof value.name === "string") profile.name = value.name;
  return {
    id: value.id,
    email: value.email,
    profile: Object.keys(profile).length ? profile : null,
    metadata: value.metadata && typeof value.metadata === "object" ? value.metadata as Record<string, unknown> : null,
  };
}

function errorMessage(error: { message?: string } | null | undefined, fallback: string) {
  return error?.message?.trim() || fallback;
}

async function syncPublicCreatorProfile(user: AuthActionUser | null) {
  if (!user) return;
  try {
    const client = createServerClient({ cookies: await cookies() });
    const profile = user.profile ?? {};
    const metadata = user.metadata ?? {};
    const name = [profile.name, metadata.name]
      .find((value): value is string => typeof value === "string" && value.trim().length > 0)
      ?.trim().slice(0, 80) || "Kelger user";
    const avatarValue = profile.presence_avatar ?? metadata.presence_avatar;
    const avatar = typeof avatarValue === "string" && presenceAvatars.some((item) => item.id === avatarValue)
      ? avatarValue
      : defaultPresenceAvatar(user.id);
    await client.database.from("studio_public_profiles").upsert(
      [{ user_id: user.id, display_name: name, avatar, updated_at: new Date().toISOString() }],
      { onConflict: "user_id" },
    );
  } catch {
    // Profile discovery is additive; auth must continue to work before migration rollout.
  }
}

export async function currentUserAction() {
  const client = createServerClient({ cookies: await cookies() });
  const { data, error } = await client.auth.getCurrentUser();
  const user = publicUser(data?.user);
  await syncPublicCreatorProfile(user);
  return { user, error: error ? errorMessage(error, "Could not load account.") : null };
}

export async function signInAction(email: string, password: string) {
  if (!isValidEmail(email) || !password) return { user: null, error: "Enter a valid email and password." };
  const auth = createAuthActions({ cookies: await cookies() });
  const { data, error } = await auth.signInWithPassword({ email, password });
  const user = publicUser(data?.user);
  if (!error) await syncPublicCreatorProfile(user);
  return {
    user,
    error: error ? errorMessage(error, "Sign in failed.") : null,
  };
}

export async function signUpAction(email: string, password: string, name: string) {
  const nameError = typeof name === "string" ? getNameValidationError(name) : "Enter your name.";
  if (nameError) return { user: null, requireEmailVerification: false, error: nameError };
  if (!isValidEmail(email)) return { user: null, requireEmailVerification: false, error: "Enter a valid email address." };
  const passwordError = getPasswordValidationError(password);
  if (passwordError) return { user: null, requireEmailVerification: false, error: passwordError };
  const auth = createAuthActions({ cookies: await cookies() });
  const redirectTo = `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/sign-in`;
  const { data, error } = await auth.signUp({ email, password, name: name.trim(), redirectTo });
  const user = publicUser(data?.user);
  if (!error && !data?.requireEmailVerification) await syncPublicCreatorProfile(user);
  return {
    user,
    requireEmailVerification: Boolean(data?.requireEmailVerification),
    error: error ? errorMessage(error, "Account creation failed.") : null,
  };
}

export async function updateProfileAction(profile: ProfileInput) {
  const client = createServerClient({ cookies: await cookies() });
  const { data, error } = await client.auth.setProfile({
    name: profile.name,
    presence_avatar: profile.avatar,
    presence_color: profile.color,
  });
  if (!error) {
    const { data: current } = await client.auth.getCurrentUser();
    const user = publicUser(current?.user);
    if (user) user.profile = data?.profile && typeof data.profile === "object" ? data.profile as Record<string, unknown> : user.profile;
    await syncPublicCreatorProfile(user);
  }
  return {
    profile: data?.profile ?? null,
    error: error ? errorMessage(error, "Profile could not be saved.") : null,
  };
}

export async function verifyEmailAction(email: string, code: string) {
  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) return { user: null, error: "Enter your email and the six-digit verification code." };
  const auth = createAuthActions({ cookies: await cookies() });
  const { data, error } = await auth.verifyEmail({ email: email.trim().toLowerCase(), otp: code });
  const user = publicUser(data?.user);
  if (!error) await syncPublicCreatorProfile(user);
  return { user, error: error ? errorMessage(error, "The code is invalid or expired.") : null };
}

export async function signOutAction() {
  const auth = createAuthActions({ cookies: await cookies() });
  const { error } = await auth.signOut();
  return { error: error ? errorMessage(error, "Sign out failed.") : null };
}

export async function sendPasswordResetEmailAction() {
  const client = createServerClient({ cookies: await cookies() });
  const { data: currentUser, error: currentUserError } = await client.auth.getCurrentUser();
  const email = currentUser?.user?.email;
  if (currentUserError || typeof email !== "string" || !email) {
    return { error: "Your account could not be found. Sign in again and try once more." };
  }

  const redirectTo = `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/reset-password`;
  const { error } = await client.auth.sendResetPasswordEmail({ email, redirectTo });
  return { error: error ? errorMessage(error, "The password reset email could not be sent.") : null };
}

export async function resetPasswordAction(otp: string, newPassword: string) {
  const passwordError = getPasswordValidationError(newPassword);
  if (passwordError) return { error: passwordError };
  if (!otp) return { error: "This password reset link is missing or expired." };

  const client = createServerClient({ cookies: await cookies() });
  const { error } = await client.auth.resetPassword({ newPassword, otp });
  return { error: error ? errorMessage(error, "The password could not be updated.") : null };
}
