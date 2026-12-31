import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium cursor-pointer transition-all duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-soft hover:brightness-105",
        destructive: "bg-destructive text-destructive-foreground shadow-sm hover:brightness-105",
        outline:
          "border border-border bg-card shadow-soft hover:border-primary/40 hover:bg-accent/70 hover:text-accent-foreground",
        secondary: "bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80",
        ghost: "hover:bg-accent/80 hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline active:scale-100",
        correction: "correction-trigger active:scale-100",
        hero: "bg-hero text-white shadow-elevated ring-1 ring-gold/45 hover:ring-gold/80 hover:brightness-110",
        gold: "bg-gold-gradient text-gold-foreground font-semibold shadow-elevated ring-1 ring-gold/50 hover:brightness-105 hover:ring-gold",
        record:
          "rounded-full bg-recording text-destructive-foreground shadow-elevated ring-4 ring-recording/20 hover:brightness-110",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-8.5 rounded-lg px-3 text-xs",
        lg: "h-11 rounded-xl px-7 text-base",
        xl: "h-13 rounded-2xl px-8 text-base",
        icon: "h-9 w-9 rounded-xl",
        orb: "h-20 w-20 rounded-full [&_svg]:size-7",
        inline: "correction-inline",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
