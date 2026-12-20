import { Skeleton } from "@/components/ui/States";
import s from "./auth.module.css";

export function AuthSkeleton() {
  return (
    <div className={s.card} role="status" aria-label="Loading">
      <Skeleton height={28} width={180} />
      <Skeleton height={44} />
      <Skeleton height={44} />
      <Skeleton height={46} />
    </div>
  );
}
