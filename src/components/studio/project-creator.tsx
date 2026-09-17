import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import type { PresenceAvatarId } from "@/lib/presence";

type Creator = { name: string; avatar: PresenceAvatarId; color: string };

export function ProjectCreator({ creator }: { creator?: Creator | null }) {
  return <div className="session-card-creator flex min-w-0 items-center gap-2">
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-mist [&>svg]:h-5 [&>svg]:w-5" style={{ backgroundColor: creator?.color || "#f5f5f5" }} aria-hidden="true">
      <PresenceAvatarGlyph avatar={creator?.avatar || "person"} />
    </span>
    <p className="m-0 min-w-0 break-words">{creator?.name.trim() ? <>Created by <span>{creator.name}</span></> : "Creator not recorded"}</p>
  </div>;
}
