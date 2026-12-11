import Link from "next/link";
import type { ComponentProps } from "react";
import s from "./ui.module.css";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "default" | "small";

function classes(variant: Variant, size: Size, extra?: string) {
  return [s.btn, s[variant], size === "small" ? s.small : "", extra ?? ""].filter(Boolean).join(" ");
}

type ButtonProps = ComponentProps<"button"> & { variant?: Variant; size?: Size };

export function Button({ variant = "primary", size = "default", className, type = "button", ...rest }: ButtonProps) {
  return <button type={type} className={classes(variant, size, className)} {...rest} />;
}

type ButtonLinkProps = ComponentProps<typeof Link> & { variant?: Variant; size?: Size };

export function ButtonLink({ variant = "primary", size = "default", className, ...rest }: ButtonLinkProps) {
  return <Link className={classes(variant, size, className)} {...rest} />;
}
