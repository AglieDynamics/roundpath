import { PublicReportNotFound } from "@/components/evaluate/PublicReportFrame";

/** Unknown and malformed ids get the same answer as an unknown report link. */
export default function VerificationNotFound() {
  return <PublicReportNotFound />;
}
