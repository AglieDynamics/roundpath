import { PublicFrame } from "@/components/lp/PublicFrame";
import s from "@/components/lp/lp.module.css";

/** Generic answer for unknown links: says nothing about whether a link ever existed. */
export default function OfferLinkNotFound() {
  return (
    <PublicFrame manager={null}>
      <h1>This link doesn’t work</h1>
      <p className={s.lead}>Check that you copied the whole link, or ask the person who sent it for a new one.</p>
    </PublicFrame>
  );
}
