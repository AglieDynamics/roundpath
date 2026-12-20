"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  deleteReportAction,
  generateReportsAction,
  publishReportsAction,
  sendReportsAction,
} from "@/app/(app)/w/[slug]/portfolio/reports/actions";
import { DialogButton } from "@/components/portfolio/positions/DialogButton";
import { field, useActionForm } from "@/components/portfolio/positions/use-action-form";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Button } from "@/components/ui/Button";
import { Checkbox, SelectField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { INVITE_TTL_DAYS } from "@/lib/lp/rules";

// ---------- generate ----------

export function GenerateForm({
  slug,
  vehicles,
  periods,
  defaultPeriod,
  disabled,
}: {
  slug: string;
  vehicles: { id: string; name: string }[];
  periods: { id: string; label: string }[];
  defaultPeriod: string;
  disabled: boolean;
}) {
  const { pending, failure, errors, run } = useActionForm();
  const [done, setDone] = useState<string | null>(null);
  return (
    <form
      className={hs.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setDone(null);
        run(
          () => generateReportsAction(slug, { vehicleId: field(data, "vehicleId"), period: field(data, "period") }),
          (r) => {
            const parts = [`${r.created} ${r.created === 1 ? "draft" : "drafts"} ready to review`];
            if (r.replaced > 0) parts.push(`${r.replaced} earlier ${r.replaced === 1 ? "draft" : "drafts"} replaced`);
            if (r.keptPublished > 0) parts.push(`${r.keptPublished} published ${r.keptPublished === 1 ? "report" : "reports"} left as they were`);
            setDone(`${parts.join("; ")}.`);
          },
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      {done ? <Alert tone="ok">{done}</Alert> : null}
      <div className={hs.filters}>
        <SelectField
          label="Vehicle"
          name="vehicleId"
          defaultValue={vehicles[0]?.id}
          options={vehicles.map((v) => ({ value: v.id, label: v.name }))}
          error={errors.vehicleId}
        />
        <SelectField
          label="Quarter"
          name="period"
          defaultValue={defaultPeriod}
          options={periods.map((p) => ({ value: p.id, label: p.label }))}
          error={errors.period}
        />
        <Button type="submit" disabled={disabled || pending} aria-busy={pending}>
          {pending ? "Generating…" : "Generate drafts"}
        </Button>
      </div>
    </form>
  );
}

// ---------- publish, send, delete ----------

function PublishButton({ slug, reportIds, label, disabled }: { slug: string; reportIds: string[]; label: string; disabled: boolean }) {
  const { pending, failure, run } = useActionForm();
  return (
    <>
      <Button size="small" disabled={disabled || pending} aria-busy={pending} onClick={() => run(() => publishReportsAction(slug, reportIds), () => undefined)}>
        {pending ? "Publishing…" : label}
      </Button>
      {failure ? (
        <span className={hs.sub} role="alert">
          {failure.error}
        </span>
      ) : null}
    </>
  );
}

function SendButton({
  slug,
  reportIds,
  label,
  description,
  disabled,
}: {
  slug: string;
  reportIds: string[];
  label: string;
  description: string;
  disabled: boolean;
}) {
  const { pending, failure, run } = useActionForm();
  const [done, setDone] = useState<string | null>(null);
  const [resend, setResend] = useState(false);
  return (
    <DialogButton label={label} title={label} size="small" variant="secondary" disabled={disabled}>
      {(close) => (
        <div className={hs.form}>
          {failure ? <Alert tone="error">{failure.error}</Alert> : null}
          {done ? (
            <Alert tone="ok">{done}</Alert>
          ) : (
            <>
              <p>{description}</p>
              <p className={hs.sub}>
                LPs who already have these reports are skipped. LPs who haven’t joined the portal get an invite link in the email (valid{" "}
                {INVITE_TTL_DAYS} days), unless an earlier invite still works. Each send is logged.
              </p>
              <Checkbox
                label="Send again to LPs who already have them"
                checked={resend}
                disabled={pending}
                onChange={(e) => setResend(e.currentTarget.checked)}
              />
            </>
          )}
          <div className={hs.formActions}>
            <Button variant="secondary" onClick={close}>
              {done ? "Close" : "Cancel"}
            </Button>
            {done ? null : (
              <Button
                disabled={pending}
                aria-busy={pending}
                onClick={() =>
                  run(
                    () => sendReportsAction(slug, reportIds, { resend }),
                    (r) => {
                      const parts = [
                        `Emails queued for ${r.recipients} ${r.recipients === 1 ? "LP" : "LPs"}${r.invited > 0 ? `, ${r.invited} with a new portal invite` : ""}.`,
                      ];
                      if (r.skipped > 0) parts.push(`${r.skipped} ${r.skipped === 1 ? "LP already has them and was" : "LPs already have them and were"} skipped.`);
                      parts.push("The send log updates as they go out.");
                      setDone(parts.join(" "));
                    },
                  )
                }
              >
                {pending ? "Sending…" : "Send emails"}
              </Button>
            )}
          </div>
        </div>
      )}
    </DialogButton>
  );
}

/** Actions for one vehicle's quarter in the archive: publish its drafts, send what's published. */
export function PeriodActions({
  slug,
  draftIds,
  publishedIds,
  name,
  disabled,
}: {
  slug: string;
  draftIds: string[];
  publishedIds: string[];
  name: string;
  disabled: boolean;
}) {
  return (
    <span className={hs.rowActions}>
      {draftIds.length > 0 ? (
        <PublishButton slug={slug} reportIds={draftIds} label={`Publish ${draftIds.length} ${draftIds.length === 1 ? "draft" : "drafts"}`} disabled={disabled} />
      ) : null}
      {publishedIds.length > 0 ? (
        <SendButton
          slug={slug}
          reportIds={publishedIds}
          label="Send to LPs"
          description={`Email each LP in ${name} a link to their published documents: the letter and their own statement, in one email per LP.`}
          disabled={disabled}
        />
      ) : null}
    </span>
  );
}

/** Actions on one report: publish or delete a draft; send a published one. */
export function ReportActions({
  slug,
  reportId,
  published,
  recipients,
  disabled,
}: {
  slug: string;
  reportId: string;
  published: boolean;
  recipients: string;
  disabled: boolean;
}) {
  const router = useRouter();
  const remove = useActionForm();
  if (published) {
    return <SendButton slug={slug} reportIds={[reportId]} label="Send to LPs" description={`Email ${recipients} a link to this report.`} disabled={disabled} />;
  }
  return (
    <span className={hs.rowActions}>
      <PublishButton slug={slug} reportIds={[reportId]} label="Publish" disabled={disabled} />
      <DialogButton label="Delete draft" title="Delete this draft" size="small" variant="ghost" disabled={disabled}>
        {(close) => (
          <div className={hs.form}>
            {remove.failure ? <Alert tone="error">{remove.failure.error}</Alert> : null}
            <p>Delete this draft? You can generate the quarter again at any time.</p>
            <div className={hs.formActions}>
              <Button variant="secondary" onClick={close}>
                Keep it
              </Button>
              <Button
                variant="danger"
                disabled={remove.pending}
                aria-busy={remove.pending}
                onClick={() =>
                  remove.run(
                    () => deleteReportAction(slug, reportId),
                    () => {
                      close();
                      router.push(`/w/${slug}/portfolio/reports`);
                    },
                  )
                }
              >
                {remove.pending ? "Deleting…" : "Delete draft"}
              </Button>
            </div>
          </div>
        )}
      </DialogButton>
    </span>
  );
}
