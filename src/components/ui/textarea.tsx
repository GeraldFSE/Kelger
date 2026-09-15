import { forwardRef, type TextareaHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(
        "flex min-h-[80px] w-full resize-y rounded-[10px] border border-mist bg-panel px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-ink-soft/60 focus-visible:border-[#afafaf] focus-visible:ring-[3px] focus-visible:ring-[#afafaf]/50 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
});
