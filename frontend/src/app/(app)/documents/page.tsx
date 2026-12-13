import DocumentsLibrary from "@/components/documents-library";
import { RequireRole } from "@/auth/RequireRole";

export default function DocumentsPage() {
  return (
    <RequireRole roles={["admin"]}>
      <DocumentsLibrary />
    </RequireRole>
  );
}
