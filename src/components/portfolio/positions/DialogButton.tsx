"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";

/**
 * A button that opens a dialog. As a function, `children` gets `close`, so a form can shut the
 * dialog once its action succeeds; plain content (for example a server-rendered soft wall) works too.
 */
export function DialogButton({
  label,
  title,
  variant = "secondary",
  size = "default",
  disabled,
  accessibleName,
  children,
}: {
  label: string;
  title: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "default" | "small";
  disabled?: boolean;
  /** Names the button in tables where several sit side by side. */
  accessibleName?: string;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button variant={variant} size={size} disabled={disabled} aria-label={accessibleName} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog open={open} onClose={close} title={title}>
        {typeof children === "function" ? children(close) : children}
      </Dialog>
    </>
  );
}
