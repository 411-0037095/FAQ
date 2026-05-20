"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 cursor-pointer select-none border",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--brand)] text-white border-[var(--brand)] hover:bg-[#4338ca] active:bg-[#3730a3]",
        primary:
          "bg-[var(--brand)] text-white border-[var(--brand)] hover:bg-[#4338ca]",
        outline:
          "bg-white text-foreground border-border hover:bg-surface-muted hover:border-border-strong",
        secondary:
          "bg-secondary text-secondary-foreground border-border hover:bg-accent",
        ghost:
          "bg-transparent text-foreground border-transparent hover:bg-accent",
        destructive:
          "bg-white text-destructive border-border hover:bg-destructive/5 hover:border-destructive/30",
        link:
          "text-[var(--brand)] border-transparent underline-offset-4 hover:underline",
      },
      size: {
        xs: "h-6 px-2 text-[11px] rounded",
        sm: "h-7 px-2.5 text-[12px]",
        default: "h-8 px-3",
        lg: "h-9 px-4 text-[13px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      ref={ref}
      {...props}
    />
  )
);
Button.displayName = "Button";

export { Button, buttonVariants };
