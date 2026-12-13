import AdminModeration from "@/components/admin-moderation";
import { RequireRole } from "@/auth/RequireRole";

export default function ModerationPage() {
  return (
    <RequireRole roles={["admin"]}>
      <AdminModeration />
    </RequireRole>
  );
}
