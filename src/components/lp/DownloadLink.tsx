import ui from "@/components/ui/ui.module.css";

/** A plain link styled as a small button, for file downloads served by route handlers (never prefetched). */
export function DownloadLink({ href, label, accessibleName }: { href: string; label: string; accessibleName: string }) {
  return (
    <a href={href} className={`${ui.btn} ${ui.ghost} ${ui.small}`} aria-label={accessibleName} download>
      {label}
    </a>
  );
}
