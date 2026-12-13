import { Suspense } from "react";
import RequestDetailView, {
  RequestDetailSkeleton,
} from "@/components/modules/request-detail";

export default function ServiceRequestDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<RequestDetailSkeleton />}>
      <RequestDetailContent params={params} />
    </Suspense>
  );
}

async function RequestDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RequestDetailView id={id} />;
}
