import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccessEnded } from "@/components/room/AccessEnded";
import { RoomSkeleton, RoomView } from "@/components/room/RoomView";
import { VerifyGate } from "@/components/room/VerifyGate";
import { ViewerFrame } from "@/components/viewer/ViewerFrame";
import {
  currentRoomState,
  findRoomGrant,
  hasLiveChallenge,
  listRoomFolders,
  readVerifiedEmail,
} from "@/lib/raise/data-room-public";
import { maskEmail } from "@/lib/raise/data-room-rules";

async function DataRoom({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const grant = await findRoomGrant(slug);
  if (!grant) notFound();

  const state = currentRoomState(grant);
  if (state !== "active") return <AccessEnded state={state} />;

  const email = await readVerifiedEmail(grant);
  if (!email) {
    return (
      <ViewerFrame company={grant.companyName}>
        <VerifyGate
          slug={slug}
          company={grant.companyName}
          maskedEmail={maskEmail(grant.recipientEmail)}
          codeSent={await hasLiveChallenge()}
        />
      </ViewerFrame>
    );
  }

  const folders = await listRoomFolders(grant);
  return (
    <RoomView
      slug={slug}
      company={grant.companyName}
      email={email}
      folders={folders}
      allowDownload={grant.allowDownload}
    />
  );
}

export default function DataRoomPage({ params }: PageProps<"/room/[slug]">) {
  return (
    <Suspense fallback={<RoomSkeleton />}>
      <DataRoom params={params} />
    </Suspense>
  );
}
