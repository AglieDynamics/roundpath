import { ViewerFrame } from "@/components/viewer/ViewerFrame";
import type { RoomState } from "@/lib/raise/data-room-rules";

const COPY: Record<Exclude<RoomState, "active">, { title: string; body: string }> = {
  revoked: {
    title: "Your access to this data room has ended",
    body: "The founder who shared it turned your access off. Ask them if you still need the files.",
  },
  expired: {
    title: "Your access to this data room has expired",
    body: "It was shared until a set date. Ask the founder who shared it to extend your access.",
  },
  closed: {
    title: "This data room is closed",
    body: "The founder who shared it no longer runs it on RoundPath. Ask them for another way to see the files.",
  },
};

/** A room that exists but can't be read any more. Says why, without revealing who shared it. */
export function AccessEnded({ state }: { state: Exclude<RoomState, "active"> }) {
  const { title, body } = COPY[state];
  return (
    <ViewerFrame company={null}>
      <h1>{title}</h1>
      <p>{body}</p>
    </ViewerFrame>
  );
}
