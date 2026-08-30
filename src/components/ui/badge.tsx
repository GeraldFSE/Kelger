import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: "neutral" | "signal" | "citrus" | "coral" | "ink";
};

const toneClasses = {
  neutral: "bg-mist/60 text-ink/70",
  signal: "bg-ink/10 text-ink",
  citrus: "bg-ink/10 text-ink-soft",
  coral: "bg-ink/10 text-ink",
  ink: "bg-ink text-panel",
};

export function Badge({ className, tone = "neutral", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-utility text-[10px] uppercase tracking-[0.14em]",
        toneClasses[tone],
        className,
      )}
      {...props}
    />
  );
}
