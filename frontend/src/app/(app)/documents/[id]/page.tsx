import { Suspense } from "react";
import DocumentDetail, {
  DocumentDetailSkeleton,
} from "@/components/document-detail";

export default function DocumentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<DocumentDetailSkeleton />}>
      <DocumentDetailContent params={params} />
    </Suspense>
  );
}

async function DocumentDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <DocumentDetail key={id} id={id} />;
}
