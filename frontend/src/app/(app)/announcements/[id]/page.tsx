import { Suspense } from "react";
import AnnouncementDetailView, {
  AnnouncementDetailSkeleton,
} from "@/components/modules/announcement-detail";

export default function AnnouncementDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<AnnouncementDetailSkeleton />}>
      <AnnouncementDetailContent params={params} />
    </Suspense>
  );
}

async function AnnouncementDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AnnouncementDetailView id={id} />;
}
