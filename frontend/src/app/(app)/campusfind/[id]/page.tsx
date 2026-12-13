import { Suspense } from "react";
import CampusFindDetailView, {
  CampusFindDetailSkeleton,
} from "@/components/modules/campusfind-detail";

export default function CampusFindDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<CampusFindDetailSkeleton />}>
      <CampusFindDetailContent params={params} />
    </Suspense>
  );
}

async function CampusFindDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CampusFindDetailView id={id} />;
}
