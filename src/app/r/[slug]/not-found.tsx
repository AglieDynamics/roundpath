import { PublicReportNotFound } from "@/components/evaluate/PublicReportFrame";

/** Unknown, malformed and turned-off links all get the same answer. */
export default function SharedReportNotFound() {
  return <PublicReportNotFound />;
}
