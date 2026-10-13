import type { Collaborator } from "./collaborative-session";
import type { AuthUser } from "./auth";

/** Account presence and this tab's transport id represent the same person. */
export function isOwnPresence(id: string, clientId: string, accountId?: string) {
  return id === clientId || (!!accountId && id === accountId);
}

export function displayCollaborators(members: Collaborator[], user: AuthUser | null): Collaborator[] {
  const self = user ? [{ id: user.id, label: user.name, avatar: user.avatar, color: user.color, isSelf: true }] : [];
  const seen = new Set(user ? [user.id] : []);
  const others = members.filter(member => !member.isSelf && member.id !== user?.id).filter(member => {
    const identity = member.accountId ? `account:${member.accountId}` : `connection:${member.id}`;
    if (seen.has(identity) || (member.accountId && seen.has(member.accountId))) return false;
    seen.add(identity);
    if (member.accountId) seen.add(member.accountId);
    return true;
  });
  return [...self, ...others];
}
