"use server";

import { cookies } from "next/headers";
import { createAuthActions, createServerClient } from "@insforge/sdk/ssr";

import { getNameValidationError, getPasswordValidationError, isValidEmail } from "@/lib/auth-validation";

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
  const value = user as { id?: unknown; email?: unknown; profile?: unknown; metadata?: unknown };
  if (typeof value.id !== "string" || typeof value.email !== "string") return null;
  return {
    id: value.id,
    email: value.email,
    profile: value.profile && typeof value.profile === "object" ? value.profile as Record<string, unknown> : null,
    metadata: value.metadata && typeof value.metadata === "object" ? value.metadata as Record<string, unknown> : null,
  };
}

function errorMessage(error: { message?: string } | null | undefined, fallback: string) {
  return error?.message?.trim() || fallback;
}

export async function currentUserAction() {
  const client = createServerClient({ cookies: await cookies() });
  const { data, error } = await client.auth.getCurrentUser();
  return { user: publicUser(data?.user), error: error ? errorMessage(error, "Could not load account.") : null };
}

export async function signInAction(email: string, password: string) {
  if (!isValidEmail(email) || !password) return { user: null, error: "Enter a valid email and password." };
  const auth = createAuthActions({ cookies: await cookies() });
  const { data, error } = await auth.signInWithPassword({ email, password });
  return {
    user: publicUser(data?.user),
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
  return {
    user: publicUser(data?.user),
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
  return {
    profile: data?.profile ?? null,
    error: error ? errorMessage(error, "Profile could not be saved.") : null,
  };
}

export async function verifyEmailAction(email: string, code: string) {
  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) return { user: null, error: "Enter your email and the six-digit verification code." };
  const auth = createAuthActions({ cookies: await cookies() });
  const { data, error } = await auth.verifyEmail({ email: email.trim().toLowerCase(), otp: code });
  return { user: publicUser(data?.user), error: error ? errorMessage(error, "The code is invalid or expired.") : null };
}

export async function resendVerificationAction(email: string) {
  if (!isValidEmail(email)) return { error: "Enter a valid email address." };
  const client = createServerClient({ cookies: await cookies() });
  const { error } = await client.auth.resendVerificationEmail({ email: email.trim().toLowerCase() });
  return { error: error ? errorMessage(error, "Could not resend the code. Try again shortly.") : null };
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
