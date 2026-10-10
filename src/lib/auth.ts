import { presenceAvatars, presenceColors, type PresenceAvatarId } from "@/lib/presence";

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  avatar: PresenceAvatarId;
  color: string;
  source: "insforge" | "local";
};

export const LOCAL_AUTH_KEY = "morrow:auth-user";
export const LOCAL_ACCOUNT_KEY = "morrow:local-account";
export const LOCAL_CREDENTIAL_KEY = "morrow:local-credential";

export function hasInsForgeConfig() {
  return Boolean(process.env.NEXT_PUBLIC_INSFORGE_URL && process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validAvatar(value: unknown): PresenceAvatarId {
  return typeof value === "string" && presenceAvatars.some((avatar) => avatar.id === value)
    ? value as PresenceAvatarId
    : "person";
}

function validColor(value: unknown) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : presenceColors[0];
}

export function normalizeAuthUser(input: unknown, source: AuthUser["source"]): AuthUser | null {
  if (!isRecord(input) || typeof input.id !== "string" || typeof input.email !== "string") return null;
  const profile = isRecord(input.profile) ? input.profile : {};
  const metadata = isRecord(input.metadata) ? input.metadata : {};
  const fallbackName = input.email.split("@")[0]?.trim() || "Guest";
  // InsForge puts the profile under `profile`/`metadata`; a local account is saved flat, as an AuthUser.
  const name = [profile.name, metadata.name, input.name].find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim() ?? fallbackName;
  const avatar = validAvatar(profile.presence_avatar ?? metadata.presence_avatar ?? input.avatar);
  const color = validColor(profile.presence_color ?? metadata.presence_color ?? input.color);
  return { id: input.id, email: input.email, name, avatar, color, source };
}

export function readLocalAuthUser() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_AUTH_KEY);
    return raw ? normalizeAuthUser(JSON.parse(raw) as unknown, "local") : null;
  } catch {
    return null;
  }
}

export function readLocalAccountUser() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_ACCOUNT_KEY) ?? window.localStorage.getItem(LOCAL_AUTH_KEY);
    return raw ? normalizeAuthUser(JSON.parse(raw) as unknown, "local") : null;
  } catch {
    return null;
  }
}

export function writeLocalAuthUser(user: AuthUser) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_AUTH_KEY, JSON.stringify(user));
  } catch {
    // The in-memory identity still protects the local prototype when storage is unavailable.
  }
}

export function writeLocalAccountUser(user: AuthUser) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_ACCOUNT_KEY, JSON.stringify(user));
  } catch {
    // The active in-memory identity still works when storage is unavailable.
  }
}

export function readLocalCredential() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_CREDENTIAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { userId?: unknown; email?: unknown; passwordHash?: unknown };
    if (typeof parsed.userId !== "string" || typeof parsed.email !== "string" || typeof parsed.passwordHash !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeLocalCredential(credential: { userId: string; email: string; passwordHash: string }) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_CREDENTIAL_KEY, JSON.stringify(credential));
  } catch {
    // The active in-memory identity still works when storage is unavailable.
  }
}

export async function hashLocalPassword(password: string) {
  if (typeof window === "undefined" || !window.crypto?.subtle) return null;
  const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(password));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function clearLocalAuthUser() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LOCAL_AUTH_KEY);
  } catch {
    // Nothing else is required when local storage is unavailable.
  }
}

export function createLocalAuthUser(email: string): AuthUser {
  const id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? `local-${crypto.randomUUID()}`
    : `local-${Math.random().toString(36).slice(2)}-${Date.now()}`;
  return { id, email, name: email.split("@")[0]?.trim() || "Guest", avatar: "person", color: presenceColors[0], source: "local" };
}

export function syncPresenceProfile(user: AuthUser | null) {
  if (typeof window === "undefined") return;
  if (!user) {
    window.sessionStorage.removeItem("utc2704:display-name");
    window.sessionStorage.removeItem("utc2704:display-email");
    window.sessionStorage.removeItem("utc2704:presence-color");
    window.sessionStorage.removeItem("utc2704:presence-avatar");
    return;
  }
  window.sessionStorage.setItem("utc2704:display-name", user.name);
  window.sessionStorage.setItem("utc2704:display-email", user.email);
  window.sessionStorage.setItem("utc2704:presence-color", user.color);
  window.sessionStorage.setItem("utc2704:presence-avatar", user.avatar);
}
