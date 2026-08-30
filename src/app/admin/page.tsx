import { AuthGate } from "@/components/auth/auth-gate";
import { AdminConsole } from "@/components/admin/admin-console";

export const metadata = {
  title: "Admin | Nodal",
  description: "Manage study environments for signed-in users and modelling projects.",
};

export default function AdminPage() {
  return <AuthGate><AdminConsole /></AuthGate>;
}
