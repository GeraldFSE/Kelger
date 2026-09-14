import { AuthGate } from "@/components/auth/auth-gate";
import { ResearchConsole } from "@/components/admin/research-console";
import { requireStudioAdmin } from "@/lib/admin-server";

export const metadata = {
  title: "Admin | Nodal",
  description: "Provision study conditions for modelling projects.",
};

export default async function AdminPage() {
  await requireStudioAdmin();
  return <AuthGate><ResearchConsole /></AuthGate>;
}
