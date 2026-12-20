import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AccessEnded } from "@/components/room/AccessEnded";
import { DownloadOnly } from "@/components/room/DownloadOnly";
import { RoomFileSkeleton } from "@/components/room/RoomView";
import { WatermarkedViewer } from "@/components/room/WatermarkedViewer";
import { date } from "@/lib/format";
import { currentRoomState, findRoomFile, findRoomGrant, readVerifiedEmail } from "@/lib/raise/data-room-public";
import { fileKind } from "@/lib/raise/data-room-rules";
import { watermarkText } from "@/lib/raise/data-room-watermark";

async function RoomFile({ params }: { params: Promise<{ slug: string; fileId: string }> }) {
  const { slug, fileId } = await params;
  const grant = await findRoomGrant(slug);
  if (!grant) notFound();

  const state = currentRoomState(grant);
  if (state !== "active") return <AccessEnded state={state} />;

  const email = await readVerifiedEmail(grant);
  const roomHref = `/room/${slug}`;
  if (!email) redirect(roomHref);

  const file = await findRoomFile(grant, fileId);
  if (!file) notFound();

  const fileHref = `${roomHref}/files/${file.id}`;
  const downloadHref = grant.allowDownload ? `${fileHref}/download` : null;
  const kind = fileKind(file.contentType);
  if (kind === "pdf" || kind === "image") {
    return (
      <WatermarkedViewer
        roomHref={roomHref}
        src={`${fileHref}/view`}
        kind={kind}
        label={file.label}
        watermark={watermarkText(email, date(new Date()))}
        downloadHref={downloadHref}
      />
    );
  }
  return (
    <DownloadOnly
      roomHref={roomHref}
      company={grant.companyName}
      label={file.label}
      contentType={file.contentType}
      sizeBytes={file.sizeBytes}
      downloadHref={downloadHref}
    />
  );
}

export default function RoomFilePage({ params }: PageProps<"/room/[slug]/files/[fileId]">) {
  return (
    <Suspense fallback={<RoomFileSkeleton />}>
      <RoomFile params={params} />
    </Suspense>
  );
}
