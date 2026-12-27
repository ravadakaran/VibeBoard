import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { twMerge } from "tailwind-merge";

export const buttonStyles = cva("button", {
  variants: { variant: { primary: "button-primary", secondary: "button-secondary", quiet: "button-quiet" } },
  defaultVariants: { variant: "primary" },
});

export function Button({ className, variant, ...props }: ComponentProps<"button"> & VariantProps<typeof buttonStyles>) {
  return <button className={twMerge(buttonStyles({ variant }), className)} {...props} />;
}
