export type PresenceAvatarId = "person" | "woman" | "man" | "cat" | "dog" | "bear" | "fox" | "robot";

export const presenceAvatars: Array<{ id: PresenceAvatarId; label: string }> = [
  { id: "person", label: "Person" },
  { id: "woman", label: "Woman" },
  { id: "man", label: "Man" },
  { id: "cat", label: "Cat" },
  { id: "dog", label: "Dog" },
  { id: "bear", label: "Bear" },
  { id: "fox", label: "Fox" },
  { id: "robot", label: "Robot" },
];

export const presenceColors = ["#E5484D", "#F08C46", "#D9A441", "#2DA66E", "#2488C6", "#606AD9", "#8D5FBA", "#CB5C91"];

export function getPresenceTextColor(color: string) {
  const hex = color.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(hex)) return "#ffffff";
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return (0.299 * red + 0.587 * green + 0.114 * blue) / 255 > 0.64 ? "#111111" : "#ffffff";
}
