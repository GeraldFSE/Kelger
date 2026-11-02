import type { Collaborator } from "./collaborative-session";
import type { AuthUser } from "./auth";

/** Account presence and this tab's transport id represent the same person. */
export function isOwnPresence(id: string, clientId: string, accountId?: string) {
  return id === clientId || (!!accountId && id === accountId);
}

export function displayCollaborators(members: Collaborator[], user: AuthUser | null): Collaborator[] {
  const self = user ? [{ id: user.id, label: user.name, avatar: user.avatar, color: user.color, isSelf: true }] : [];
  const byIdentity = new Map<string, Collaborator>();
  for (const member of members) {
    if (member.isSelf || member.id === user?.id || member.accountId === user?.id) continue;
    const identity = member.accountId ? `account:${member.accountId}` : `connection:${member.id}`;
    const current = byIdentity.get(identity);
    // InsForge's initial roster uses the account ID, while Kelger's profile
    // broadcast uses a per-tab ID. Keep one avatar and prefer the richer profile.
    const hasProfileIdentity = !!member.accountId && member.id !== member.accountId;
    const currentHasProfileIdentity = !!current?.accountId && current.id !== current.accountId;
    if (!current || (hasProfileIdentity && !currentHasProfileIdentity)) byIdentity.set(identity, member);
  }
  return [...self, ...byIdentity.values()];
}
