import AdminUsers from "@/components/admin-users";
import { RequireRole } from "@/auth/RequireRole";

export default function UsersPage() {
  return (
    <RequireRole roles={["admin"]}>
      <AdminUsers />
    </RequireRole>
  );
}
