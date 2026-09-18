import { AuthGate } from "@/components/auth/auth-gate";
import { ResearchConsole } from "@/components/admin/research-console";
import { requireStudioAdmin } from "@/lib/admin-server";

export const metadata = {
  title: "Admin | Kelger",
  description: "Manage projects and the user-experience pilot.",
};

export default async function AdminPage() {
  await requireStudioAdmin();
  return <AuthGate><ResearchConsole /></AuthGate>;
}
