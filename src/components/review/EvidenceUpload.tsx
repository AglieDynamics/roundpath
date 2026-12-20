"use client";

import { useRef, useState } from "react";
import { beginEvidenceUploadAction, finishEvidenceUploadAction } from "@/app/review/orders/[id]/actions";
import { materialContentType, putWithProgress } from "@/components/evaluate/upload";
import { Button } from "@/components/ui/Button";
import ui from "@/components/ui/ui.module.css";
import { acceptFor, UPLOAD_RULES } from "@/lib/upload-rules";
import type { GateId } from "@/lib/taxonomy";
import r from "./review.module.css";

const RULE = UPLOAD_RULES.order_input;

type UploadState = { kind: "idle" } | { kind: "uploading"; name: string; ratio: number } | { kind: "error"; message: string } | { kind: "done"; name: string };

/**
 * Attaches a working file to the open gate: straight to storage with real progress, then
 * checked on the server and kept with the order.
 */
export function EvidenceUpload({ orderId, gate, customer }: { orderId: string; gate: GateId; customer: "founder" | "investor" }) {
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [state, setState] = useState<UploadState>({ kind: "idle" });

  const upload = async (file: File) => {
    const contentType = materialContentType(file);
    if (!contentType) {
      setState({ kind: "error", message: `That file type isn’t accepted. Use ${RULE.label}.` });
      return;
    }
    setState({ kind: "uploading", name: file.name, ratio: 0 });
    try {
      const begun = await beginEvidenceUploadAction(orderId, { gate, filename: file.name, contentType, sizeBytes: file.size });
      if (!begun.ok) {
        setState({ kind: "error", message: begun.error });
        return;
      }
      abort.current = new AbortController();
      await putWithProgress(begun.data.uploadUrl, file, contentType, (ratio) => setState({ kind: "uploading", name: file.name, ratio }), abort.current.signal);
      const finished = await finishEvidenceUploadAction(orderId, { gate, fileId: begun.data.fileId });
      if (!finished.ok) {
        setState({ kind: "error", message: finished.error });
        return;
      }
      setState({ kind: "done", name: file.name });
    } catch (error) {
      // Storage refused the PUT, the network dropped, or the reviewer cancelled.
      const cancelled = error instanceof DOMException && error.name === "AbortError";
      setState(cancelled ? { kind: "idle" } : { kind: "error", message: "The upload didn’t finish. Check your connection and try again." });
    } finally {
      abort.current = null;
      if (input.current) input.current.value = "";
    }
  };

  const busy = state.kind === "uploading";
  return (
    <div className={r.upload}>
      <label className={ui.field}>
        Add a working file
        <input
          ref={input}
          type="file"
          className={`${ui.control} ${ui.file}`}
          accept={acceptFor("order_input")}
          disabled={busy}
          aria-describedby={`evidence-${gate}-hint`}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) void upload(file);
          }}
        />
        <span id={`evidence-${gate}-hint`} className={ui.hint}>
          {RULE.label}. Kept with the order; the {customer} doesn’t see it.
        </span>
      </label>
      {state.kind === "uploading" ? (
        <div className={r.upload}>
          <div className={r.fieldFoot}>
            <span>Uploading {state.name}</span>
            <span className="num">{Math.round(state.ratio * 100)}%</span>
          </div>
          <div
            className={r.progress}
            role="progressbar"
            aria-label={`Uploading ${state.name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(state.ratio * 100)}
          >
            <i style={{ width: `${Math.round(state.ratio * 100)}%` }} />
          </div>
          <div>
            <Button variant="ghost" size="small" onClick={() => abort.current?.abort()}>
              Cancel upload
            </Button>
          </div>
        </div>
      ) : null}
      <span className={`${r.saveState} ${state.kind === "error" ? r.saveError : ""}`} role="status" aria-live="polite">
        {state.kind === "error" ? state.message : state.kind === "done" ? `${state.name} added.` : ""}
      </span>
    </div>
  );
}
