import { Pill, type Tone } from "@/components/ui/Layout";
import { SLA_LABEL } from "@/lib/review/console";
import type { SlaStatus } from "@/lib/review/rules";

const TONE: Record<SlaStatus, Tone> = { on_track: "ok", due_soon: "warn", late: "danger", paused: "neutral" };

/** Delivery clock status: amber within 24 hours of the promise, red once it has passed. */
export function SlaPill({ status }: { status: SlaStatus | null }) {
  if (status === null) return <Pill>No promise yet</Pill>;
  return <Pill tone={TONE[status]}>{SLA_LABEL[status]}</Pill>;
}
