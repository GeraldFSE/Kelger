import type { PresenceAvatarId } from "@/lib/presence";

export const fluentAvatarSources: Record<PresenceAvatarId, string> = {
  person: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Person/Default/Color/person_color_default.svg",
  woman: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Woman/Default/Color/woman_color_default.svg",
  man: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Man/Default/Color/man_color_default.svg",
  cat: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Cat/Color/cat_color.svg",
  dog: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Dog/Color/dog_color.svg",
  bear: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Bear/Color/bear_color.svg",
  fox: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Fox/Color/fox_color.svg",
  robot: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Robot/Color/robot_color.svg",
};

export function PresenceAvatarGlyph({ avatar }: { avatar: PresenceAvatarId }) {
  return (
    <svg className="presence-avatar-glyph" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <image href={fluentAvatarSources[avatar] ?? fluentAvatarSources.person} width="32" height="32" preserveAspectRatio="xMidYMid meet" />
    </svg>
  );
}
