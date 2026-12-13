"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { HEIGHT_MESSAGE } from "@/lib/intake/form-embed";

/**
 * Inside the embed iframe: tells the page around it how tall the form is, so the embed script
 * can size the iframe without scrollbars. The target origin is "*" because the form can't know
 * which site embeds it, and the message carries nothing but the height.
 */
export function HeightReporter({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.parent === window) return;
    const report = () => window.parent.postMessage({ type: HEIGHT_MESSAGE, height: Math.ceil(el.getBoundingClientRect().height) }, "*");
    const observer = new ResizeObserver(report);
    observer.observe(el);
    report();
    return () => observer.disconnect();
  }, []);

  return <div ref={ref}>{children}</div>;
}
