import { defaultPresenceAvatar, defaultPresenceColor, presenceAvatars, type PresenceAvatarId } from "@/lib/presence";

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  avatar: PresenceAvatarId;
  color: string;
  source: "insforge";
};

export function hasInsForgeConfig() {
  return Boolean(process.env.NEXT_PUBLIC_INSFORGE_URL && process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validAvatar(value: unknown, fallback: PresenceAvatarId): PresenceAvatarId {
  return typeof value === "string" && presenceAvatars.some((avatar) => avatar.id === value)
    ? value as PresenceAvatarId
    : fallback;
}

function validColor(value: unknown, fallback: string) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

export function normalizeAuthUser(input: unknown, source: AuthUser["source"]): AuthUser | null {
  if (!isRecord(input) || typeof input.id !== "string" || typeof input.email !== "string") return null;
  const profile = isRecord(input.profile) ? input.profile : {};
  const metadata = isRecord(input.metadata) ? input.metadata : {};
  const fallbackName = input.email.split("@")[0]?.trim() || "Guest";
  // InsForge puts the profile under `profile`/`metadata`; older responses carry it flat on the user.
  const name = [profile.name, metadata.name, input.name].find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim() ?? fallbackName;
  const avatar = validAvatar(profile.presence_avatar ?? metadata.presence_avatar ?? input.avatar, defaultPresenceAvatar(input.id));
  const color = validColor(profile.presence_color ?? metadata.presence_color ?? input.color, defaultPresenceColor(input.id));
  return { id: input.id, email: input.email, name, avatar, color, source };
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
