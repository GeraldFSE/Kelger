import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import type { PresenceAvatarId } from "@/lib/presence";

type Creator = { name: string; avatar: PresenceAvatarId; color?: string };

export function ProjectCreator({ creator, shared = false }: { creator?: Creator | null; shared?: boolean }) {
  return <div className="session-card-creator flex min-w-0 items-center gap-2">
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-mist bg-transparent [&>svg]:h-5 [&>svg]:w-5" aria-hidden="true">
      <PresenceAvatarGlyph avatar={creator?.avatar || "person"} />
    </span>
    <p className="m-0 min-w-0 break-words">{creator?.name.trim() ? <>Created by <span>{creator.name}</span></> : shared ? "Creator name unavailable" : "Creator not recorded"}</p>
  </div>;
}
