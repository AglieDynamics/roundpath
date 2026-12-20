import { ApplyFrame } from "@/components/intake/apply/ApplyFrame";
import s from "@/components/intake/apply/apply.module.css";

/** Generic answer for unknown or closed forms: says nothing about whether a form ever existed. */
export default function ApplyNotFound() {
  return (
    <ApplyFrame investorName={null} accent={null} embedded={false}>
      <div className={`${s.sheet} ${s.missing}`}>
        <h1>This form isn’t available</h1>
        <p>Check that you copied the whole link, or ask the investor who shared it for a new one.</p>
      </div>
    </ApplyFrame>
  );
}
