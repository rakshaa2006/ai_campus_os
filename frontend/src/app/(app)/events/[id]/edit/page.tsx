import { Suspense } from "react";
import { RequireRole } from "@/auth/RequireRole";
import EventEditor, {
  EventEditorSkeleton,
} from "@/components/modules/event-editor";

export default function EditEventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <RequireRole roles={["faculty", "admin"]}>
      <Suspense fallback={<EventEditorSkeleton />}>
        <EditEventContent params={params} />
      </Suspense>
    </RequireRole>
  );
}

async function EditEventContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <EventEditor mode="edit" eventId={id} />;
}
