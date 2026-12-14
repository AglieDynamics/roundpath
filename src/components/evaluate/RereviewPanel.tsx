import Link from "next/link";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { date } from "@/lib/format";
import { REREVIEW_WINDOW_DAYS, type RuleCheck } from "@/lib/review/rules";
import s from "./evaluate.module.css";

const DAY_MS = 86_400_000;

/**
 * The free re-review of a released Premium report: the way in while it is open, the
 * re-review already under way, or why it isn't available.
 */
export function RereviewPanel({
  slug,
  orderId,
  releasedAt,
  check,
  existingId,
  rereviewOfId,
  canOrder,
}: {
  slug: string;
  orderId: string;
  releasedAt: Date;
  check: RuleCheck;
  existingId: string | null;
  /** Set when this order is itself the re-review. */
  rereviewOfId: string | null;
  canOrder: boolean;
}) {
  const orderHref = (id: string) => `/w/${slug}/raise/evaluations/${id}`;
  let body: ReactNode;
  if (rereviewOfId) {
    body = (
      <p className={s.muted}>
        This report is your free re-review. <Link href={orderHref(rereviewOfId)}>Open the first report</Link> to compare.
      </p>
    );
  } else if (existingId) {
    body = (
      <p className={s.muted}>
        You requested your free re-review. <Link href={orderHref(existingId)}>Follow it here</Link>.
      </p>
    );
  } else if (check.ok) {
    body = (
      <>
        <p className={s.muted}>
          Fixed the gaps this report names? Upload the new material and it goes through the six gates again at no charge. Open
          until <span className="num">{date(new Date(releasedAt.getTime() + REREVIEW_WINDOW_DAYS * DAY_MS))}</span>.
        </p>
        {canOrder ? (
          <div className={s.memoActions}>
            <ButtonLink href={`/w/${slug}/raise/evaluations/new?tier=premium&rereview=${orderId}`} variant="secondary">
              Request your free re-review
            </ButtonLink>
          </div>
        ) : null}
      </>
    );
  } else {
    body = <p className={s.muted}>{check.reason}</p>;
  }
  return (
    <section className={s.section} aria-labelledby="rereview-title">
      <h2 id="rereview-title">Free re-review</h2>
      {body}
    </section>
  );
}
