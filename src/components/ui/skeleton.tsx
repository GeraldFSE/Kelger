import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

/** shadcn Skeleton; the pulse is disabled under reduced motion per design.md. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-[6px] bg-[#ececec] motion-safe:animate-pulse", className)} {...props} />;
}
