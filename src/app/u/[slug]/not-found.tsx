import { UpdateFrame } from "@/components/updates/UpdateFrame";
import s from "@/components/updates/updates.module.css";

/** Generic answer for unknown links: says nothing about whether a link ever existed. */
export default function UpdateLinkNotFound() {
  return (
    <UpdateFrame investor={null}>
      <div className={s.intro}>
        <h1>This link doesn’t work</h1>
        <p>Check that you copied the whole link, or ask the investor who sent it for a new one.</p>
      </div>
    </UpdateFrame>
  );
}
