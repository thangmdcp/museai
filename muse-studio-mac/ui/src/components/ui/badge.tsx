import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground shadow-xs hover:bg-primary/80",
        secondary: "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80",
        destructive: "border-transparent bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/80",
        outline: "text-foreground border-slate-200",
        pillBlue: "border-blue-200 bg-blue-50 text-blue-700 font-semibold shadow-xs",
        pillGreen: "border-emerald-200 bg-emerald-50 text-emerald-700 font-semibold shadow-xs",
        pillOrange: "border-orange-200 bg-orange-50 text-orange-700 font-semibold shadow-xs",
        pillRed: "border-rose-200 bg-rose-50 text-rose-700 font-semibold shadow-xs",
        pillPurple: "border-purple-200 bg-purple-50 text-purple-700 font-semibold shadow-xs",
        pillSlate: "border-slate-200 bg-slate-100 text-slate-700 font-medium",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
