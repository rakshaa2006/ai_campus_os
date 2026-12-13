import { Suspense } from "react";
import CampusFindEditor, {
  CampusFindEditorSkeleton,
} from "@/components/modules/campusfind-editor";

export default function EditCampusFindItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<CampusFindEditorSkeleton />}>
      <EditCampusFindContent params={params} />
    </Suspense>
  );
}

async function EditCampusFindContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CampusFindEditor mode="edit" itemId={id} />;
}
