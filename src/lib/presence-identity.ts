import type { Collaborator } from "./collaborative-session";
import type { AuthUser } from "./auth";

/** Account presence and this tab's transport id represent the same person. */
export function isOwnPresence(id: string, clientId: string, accountId?: string) {
  return id === clientId || (!!accountId && id === accountId);
}

export function displayCollaborators(members: Collaborator[], user: AuthUser | null): Collaborator[] {
  if (!user) return members;
  const others = members.filter(member => !member.isSelf && member.id !== user.id);
  return [{ id: user.id, label: user.name, avatar: user.avatar, color: user.color, isSelf: true }, ...others];
}
