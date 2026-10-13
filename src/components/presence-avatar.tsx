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
  alien: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Alien/Color/alien_color.svg",
  chicken: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Chicken/Color/chicken_color.svg",
  dragon: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Dragon/Color/dragon_color.svg",
  frog: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Frog/Color/frog_color.svg",
  hedgehog: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Hedgehog/Color/hedgehog_color.svg",
  koala: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Koala/Color/koala_color.svg",
  lion: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Lion/Color/lion_color.svg",
  monkey: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Monkey/Color/monkey_color.svg",
  mouse: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Mouse/Color/mouse_color.svg",
  owl: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Owl/Color/owl_color.svg",
  panda: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Panda/Color/panda_color.svg",
  penguin: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Penguin/Color/penguin_color.svg",
  rabbit: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Rabbit/Color/rabbit_color.svg",
  raccoon: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Raccoon/Color/raccoon_color.svg",
  sloth: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Sloth/Color/sloth_color.svg",
  tiger: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Tiger/Color/tiger_color.svg",
  turtle: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Turtle/Color/turtle_color.svg",
  unicorn: "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/Unicorn/Color/unicorn_color.svg",
};

export function PresenceAvatarGlyph({ avatar }: { avatar: PresenceAvatarId }) {
  return (
    <svg className="presence-avatar-glyph" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <image href={fluentAvatarSources[avatar] ?? fluentAvatarSources.person} width="32" height="32" preserveAspectRatio="xMidYMid meet" />
    </svg>
  );
}
