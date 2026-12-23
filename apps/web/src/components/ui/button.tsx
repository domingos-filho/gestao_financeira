import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const variants = {
  primary: "bg-action text-action-ink hover:opacity-90 active:opacity-100 active:translate-y-px",
  outline: "bg-well text-ink hover:outline hover:outline-1 hover:outline-control",
  ghost: "text-ink hover:bg-well",
  danger: "bg-danger-soft text-danger hover:outline hover:outline-1 hover:outline-danger"
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof variants;
  size?: "md" | "sm" | "icon";
  busy?: boolean;
};

export const buttonClass = (variant: keyof typeof variants = "primary", size: ButtonProps["size"] = "md", className?: string) =>
  cn(
    "inline-flex items-center justify-center gap-2 rounded font-bold transition duration-150 ease-out disabled:opacity-55 disabled:active:translate-y-0",
    size === "md" ? "h-11 px-4 text-sm" : size === "sm" ? "h-9 px-3 text-sm" : "h-11 w-11 shrink-0",
    variants[variant],
    className
  );

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant, size, busy, className, disabled, type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={buttonClass(variant, size, className)}
      {...props}
    />
  )
);
Button.displayName = "Button";
