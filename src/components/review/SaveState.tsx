import { saveStatusText, type SaveStatus } from "./use-autosave";
import r from "./review.module.css";

/** The live "Saving… / Saved" line under an autosaving field. */
export function SaveState({ status }: { status: SaveStatus }) {
  return (
    <span className={`${r.saveState} ${status.kind === "error" ? r.saveError : ""}`} role="status" aria-live="polite">
      {saveStatusText(status)}
    </span>
  );
}
