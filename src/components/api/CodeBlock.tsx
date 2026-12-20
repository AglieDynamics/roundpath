import { CopyText } from "./CopyText";
import s from "./api.module.css";

/** A copyable code sample. The block scrolls sideways on small screens and can be scrolled by keyboard. */
export function CodeBlock({ code, label }: { code: string; label: string }) {
  return (
    <div className={s.code}>
      <div className={s.codeBar}>
        <span>{label}</span>
        <CopyText text={code} accessibleName={`Copy ${label.toLowerCase()}`} />
      </div>
      <pre tabIndex={0} aria-label={label}>
        <code>{code}</code>
      </pre>
    </div>
  );
}
