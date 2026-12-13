import { RequireRole } from "@/auth/RequireRole";
import EventEditor from "@/components/modules/event-editor";

export default function NewEventPage() {
  return (
    <RequireRole roles={["faculty", "admin"]}>
      <EventEditor mode="create" />
    </RequireRole>
  );
}
