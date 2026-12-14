"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  answerQuestionsAction,
  beginAnswerUploadAction,
  finishAnswerUploadAction,
} from "@/app/(app)/w/[slug]/raise/evaluations/[orderId]/actions";
import { Button } from "@/components/ui/Button";
import { TextAreaField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { UPLOAD_RULES } from "@/lib/upload-rules";
import s from "./evaluate.module.css";
import { materialContentType, uploadDirect } from "./upload";
import { UploadRow, type UploadPhase } from "./UploadRow";

const RULE = UPLOAD_RULES.order_input;
const ACCEPT = ".pdf,.csv,.xlsx,.docx";

type Attachment = {
  key: string;
  name: string;
  size: number;
  phase: UploadPhase;
  progress: number;
  fileId: string | null;
  error: string | null;
};

/**
 * Answers the reviewers' open questions with text, evidence files or both. Files go straight
 * to storage with progress and are checked on the server before the answer can be sent.
 * Sending restarts the delivery clock.
 */
export function AnswerForm({ slug, orderId }: { slug: string; orderId: string }) {
  const [body, setBody] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [pending, start] = useTransition();
  const controllers = useRef(new Map<string, AbortController>());
  const picker = useRef<HTMLInputElement>(null);

  // Leaving the page cancels uploads in flight.
  useEffect(() => {
    const live = controllers.current;
    return () => live.forEach((c) => c.abort());
  }, []);

  const update = (key: string, patch: Partial<Attachment>) =>
    setAttachments((list) => list.map((a) => (a.key === key ? { ...a, ...patch } : a)));

  const remove = (key: string) => {
    controllers.current.get(key)?.abort();
    controllers.current.delete(key);
    setAttachments((list) => list.filter((a) => a.key !== key));
  };

  const upload = async (file: File) => {
    const key = crypto.randomUUID();
    const base: Attachment = { key, name: file.name, size: file.size, phase: "uploading", progress: 0, fileId: null, error: null };
    const contentType = materialContentType(file);
    if (!contentType || file.size > RULE.maxBytes) {
      setAttachments((list) => [...list, { ...base, phase: "failed", error: `Use ${RULE.label}.` }]);
      return;
    }
    setAttachments((list) => [...list, base]);
    const controller = new AbortController();
    controllers.current.set(key, controller);
    try {
      const outcome = await uploadDirect(
        file,
        contentType,
        {
          begin: (meta) => beginAnswerUploadAction(slug, orderId, meta),
          finish: (fileId) => finishAnswerUploadAction(slug, orderId, fileId),
        },
        (phase, progress) => update(key, { phase, progress }),
        controller.signal,
      );
      update(key, outcome.ok ? { phase: "ready", fileId: outcome.fileId } : { phase: "failed", error: outcome.error });
    } catch (uploadError) {
      // Removing the file aborts its upload; the attachment is already gone.
      if (!(uploadError instanceof DOMException && uploadError.name === "AbortError")) throw uploadError;
    } finally {
      controllers.current.delete(key);
    }
  };

  const uploading = attachments.some((a) => a.phase === "uploading" || a.phase === "verifying");
  const fileIds = attachments.flatMap((a) => (a.phase === "ready" && a.fileId ? [a.fileId] : []));

  const submit = () => {
    setError(null);
    setFieldError(undefined);
    if (uploading) {
      setError("Wait for the uploads to finish.");
      return;
    }
    if (body.trim() === "" && fileIds.length === 0) {
      setFieldError("Write an answer or attach a file");
      return;
    }
    start(async () => {
      const result = await answerQuestionsAction(slug, orderId, { body, fileIds });
      if (!result.ok) {
        setError(result.error);
        setFieldError(result.fieldErrors?.body);
        return;
      }
      setBody("");
      setAttachments([]);
    });
  };

  return (
    <form
      className={s.answer}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <TextAreaField
        label="Your answer"
        name="answer"
        rows={5}
        value={body}
        maxLength={5000}
        hint="Answer every open question here. Attach the evidence the reviewer asked for."
        error={fieldError}
        disabled={pending}
        onChange={(e) => setBody(e.currentTarget.value)}
      />
      <div className={s.slotHead}>
        <div>
          <b>Evidence</b>
          <p className={s.small}>{RULE.label}. Optional.</p>
        </div>
        <Button variant="secondary" size="small" disabled={pending} onClick={() => picker.current?.click()}>
          Attach a file
        </Button>
        <input
          ref={picker}
          className={s.fileInput}
          type="file"
          accept={ACCEPT}
          multiple
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const picked = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = "";
            picked.forEach((f) => void upload(f));
          }}
        />
      </div>
      {attachments.length > 0 ? (
        <ul className={s.files}>
          {attachments.map((a) => (
            <UploadRow
              key={a.key}
              name={a.name}
              size={a.size}
              phase={a.phase}
              progress={a.progress}
              error={a.error}
              disabled={pending}
              onRemove={() => remove(a.key)}
              ready={<span className={s.fileStatus}>Ready to send.</span>}
            />
          ))}
        </ul>
      ) : null}
      <div className={s.submitRow}>
        <p className={s.small}>Sending marks every open question answered and restarts the delivery clock.</p>
        <Button type="submit" disabled={pending || uploading} aria-busy={pending}>
          {pending ? "Sending…" : "Send answer"}
        </Button>
      </div>
    </form>
  );
}
