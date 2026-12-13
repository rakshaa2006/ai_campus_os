import { Suspense } from "react";
import { RequireRole } from "@/auth/RequireRole";
import AnnouncementEditor, {
  AnnouncementEditorSkeleton,
} from "@/components/modules/announcement-editor";

export default function EditAnnouncementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <RequireRole roles={["faculty", "admin"]}>
      <Suspense fallback={<AnnouncementEditorSkeleton />}>
        <EditAnnouncementContent params={params} />
      </Suspense>
    </RequireRole>
  );
}

async function EditAnnouncementContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AnnouncementEditor mode="edit" announcementId={id} />;
}
