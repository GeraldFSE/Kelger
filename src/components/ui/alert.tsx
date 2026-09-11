import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

/** shadcn Alert in the monochrome palette: meaning is carried by the icon and title, not colour. */
const alertVariants = cva(
  "relative w-full rounded-[10px] border px-3.5 py-3 text-sm text-ink [&>svg]:absolute [&>svg]:left-3.5 [&>svg]:top-3.5 [&>svg]:size-4 [&>svg~*]:pl-6",
  {
    variants: {
      variant: {
        default: "border-mist bg-panel",
        muted: "border-dashed border-mist bg-[#f7f7f7]",
        destructive: "border-ink bg-panel",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export const Alert = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>>(function Alert({ className, variant, ...props }, ref) {
  return <div ref={ref} role="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
});

export const AlertTitle = forwardRef<HTMLHeadingElement, HTMLAttributes<HTMLHeadingElement>>(function AlertTitle({ className, ...props }, ref) {
  return <h5 ref={ref} className={cn("mb-1 font-semibold leading-none tracking-tight", className)} {...props} />;
});

export const AlertDescription = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(function AlertDescription({ className, ...props }, ref) {
  return <div ref={ref} className={cn("text-[0.8rem] leading-relaxed text-ink-soft [&_p]:m-0", className)} {...props} />;
});
