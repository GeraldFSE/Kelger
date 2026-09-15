import type { Metadata } from "next";

import { ResearchConsole } from "@/components/admin/research-console";
import { AuthGate } from "@/components/auth/auth-gate";
import { requireStudioAdmin } from "@/lib/admin-server";

export const metadata: Metadata = {
  title: "Study analytics | Nodal",
  description: "Compare consented study outcomes and modelling activity.",
};

export default async function AdminAnalyticsPage() {
  await requireStudioAdmin();
  return <AuthGate><ResearchConsole analytics /></AuthGate>;
}
