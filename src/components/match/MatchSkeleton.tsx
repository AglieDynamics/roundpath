import { Skeleton } from "@/components/ui/States";
import f from "@/components/site/filters.module.css";
import s from "./match.module.css";

/** Stand-in for the result list while Match ranks the directory. */
export function MatchResultsSkeleton() {
  return (
    <div role="status" aria-label="Loading matches" className={s.list}>
      <Skeleton height={30} width={260} />
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} height={128} />
      ))}
    </div>
  );
}

/** Stand-in for the form and results on first load. */
export function MatchSkeleton() {
  return (
    <div className={f.split}>
      <div className={f.rail} aria-hidden="true">
        <Skeleton height={22} width={120} />
        <Skeleton height={44} />
        <Skeleton height={140} />
        <Skeleton height={44} />
        <Skeleton height={44} />
        <Skeleton height={44} />
      </div>
      <MatchResultsSkeleton />
    </div>
  );
}
