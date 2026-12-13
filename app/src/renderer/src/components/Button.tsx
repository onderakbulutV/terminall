// The window's one set of buttons: four looks, two sizes, one corner and one type size everywhere, so a button
// looks the same in Settings, General Agent Chat, Agents and the dialogs.
import type { ButtonHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "md" | "sm";

const BASE = "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-body font-medium transition-colors disabled:cursor-default disabled:opacity-50";
const SIZE: Record<ButtonSize, string> = { md: "h-8 px-3.5", sm: "h-7 px-2.5" };
const VARIANT: Record<ButtonVariant, string> = {
  /** The one thing to do here: filled with the accent. */
  primary: "bg-accent text-bg hover:brightness-110 disabled:hover:brightness-100",
  /** Another choice: a quiet outline. */
  secondary: "border border-border bg-bar text-text hover:border-border-focus hover:text-bright",
  /** A minor action or a toggle: text only until hovered. */
  ghost: "text-muted hover:bg-row-hover hover:text-bright aria-pressed:bg-row-hover aria-pressed:text-bright aria-expanded:bg-row-hover aria-expanded:text-bright",
  /** Removes or stops something. */
  danger: "border border-err/40 text-err hover:bg-err/10",
};

/** The classes of a button, for the few places that need them on another element. */
export const buttonClass = (variant: ButtonVariant = "secondary", size: ButtonSize = "md", extra = ""): string =>
  `${BASE} ${SIZE[size]} ${VARIANT[variant]} ${extra}`;

export function Button({ variant = "secondary", size = "md", className = "", ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button type="button" {...rest} className={buttonClass(variant, size, className)} />;
}

/** A square button with only an icon; `label` is its tip and its name for screen readers. */
export function IconOnlyButton({ label, size = "md", className = "", children, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: ButtonSize }) {
  return (
    <button type="button" aria-label={label} title={label} {...rest}
      className={`${BASE} ${size === "md" ? "size-8" : "size-7"} ${VARIANT.ghost} ${className}`}>
      {children}
    </button>
  );
}
