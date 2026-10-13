export type PresenceAvatarId =
  | "person" | "woman" | "man" | "cat" | "dog" | "bear" | "fox" | "robot"
  | "alien" | "chicken" | "dragon" | "frog" | "hedgehog" | "koala" | "lion" | "monkey"
  | "mouse" | "owl" | "panda" | "penguin" | "rabbit" | "raccoon" | "sloth" | "tiger" | "turtle" | "unicorn";

export const presenceAvatars: Array<{ id: PresenceAvatarId; label: string }> = [
  { id: "person", label: "Person" },
  { id: "woman", label: "Woman" },
  { id: "man", label: "Man" },
  { id: "cat", label: "Cat" },
  { id: "dog", label: "Dog" },
  { id: "bear", label: "Bear" },
  { id: "fox", label: "Fox" },
  { id: "robot", label: "Robot" },
  { id: "alien", label: "Alien" },
  { id: "chicken", label: "Chicken" },
  { id: "dragon", label: "Dragon" },
  { id: "frog", label: "Frog" },
  { id: "hedgehog", label: "Hedgehog" },
  { id: "koala", label: "Koala" },
  { id: "lion", label: "Lion" },
  { id: "monkey", label: "Monkey" },
  { id: "mouse", label: "Mouse" },
  { id: "owl", label: "Owl" },
  { id: "panda", label: "Panda" },
  { id: "penguin", label: "Penguin" },
  { id: "rabbit", label: "Rabbit" },
  { id: "raccoon", label: "Raccoon" },
  { id: "sloth", label: "Sloth" },
  { id: "tiger", label: "Tiger" },
  { id: "turtle", label: "Turtle" },
  { id: "unicorn", label: "Unicorn" },
];

export const presenceColors = ["#E5484D", "#F08C46", "#D9A441", "#2DA66E", "#2488C6", "#606AD9", "#8D5FBA", "#CB5C91"];

function hashIdentity(identity: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < identity.length; index += 1) {
    hash ^= identity.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Stable defaults keep accounts recognisable without overriding a saved profile choice. */
export function defaultPresenceAvatar(identity: string): PresenceAvatarId {
  const index = hashIdentity(identity) % presenceAvatars.length;
  return presenceAvatars[index].id;
}

export function defaultPresenceColor(identity: string) {
  return presenceColors[hashIdentity(identity) % presenceColors.length];
}

export function getPresenceTextColor(color: string) {
  const hex = color.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(hex)) return "#ffffff";
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return (0.299 * red + 0.587 * green + 0.114 * blue) / 255 > 0.64 ? "#111111" : "#ffffff";
}
