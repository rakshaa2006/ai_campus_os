import { RequireRole } from "@/auth/RequireRole";
import AnnouncementEditor from "@/components/modules/announcement-editor";

export default function NewAnnouncementPage() {
  return (
    <RequireRole roles={["faculty", "admin"]}>
      <AnnouncementEditor mode="create" />
    </RequireRole>
  );
}
