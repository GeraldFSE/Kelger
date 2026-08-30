import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export function Kbd({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        "pointer-events-none inline-flex min-h-5 items-center justify-center rounded-[5px] border border-mist bg-canvas px-1.5 font-utility text-[10px] font-medium leading-none text-ink-soft shadow-[0_1px_0_rgba(0,0,0,0.08)]",
        className,
      )}
      {...props}
    />
  );
}

export function KbdGroup({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={cn("inline-flex items-center gap-1", className)} {...props} />;
}
