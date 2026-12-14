import { ViewerFrame } from "@/components/viewer/ViewerFrame";

/** Unknown and malformed ids: says nothing about whether a report exists, and points back to the report. */
export default function VerificationNotFound() {
  return (
    <ViewerFrame company={null} tagline="RoundPath report verification">
      <h1>This report can’t be verified</h1>
      <p>
        This verification link doesn’t match a shared report. Open the report and use its “See the verification page” link,
        or check that you copied the whole address.
      </p>
    </ViewerFrame>
  );
}
