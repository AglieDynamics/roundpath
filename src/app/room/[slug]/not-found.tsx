import { ViewerFrame } from "@/components/viewer/ViewerFrame";

/** Generic answer for unknown rooms and files: says nothing about whether a room ever existed. */
export default function RoomNotFound() {
  return (
    <ViewerFrame company={null}>
      <h1>This link doesn’t work</h1>
      <p>Check that you copied the whole link, or ask the person who shared it for a new one.</p>
    </ViewerFrame>
  );
}
