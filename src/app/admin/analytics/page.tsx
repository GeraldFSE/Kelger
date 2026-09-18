import type { Metadata } from "next";

import { ResearchConsole } from "@/components/admin/research-console";
import { AuthGate } from "@/components/auth/auth-gate";
import { requireStudioAdmin } from "@/lib/admin-server";

export const metadata: Metadata = {
  title: "UX analytics | Kelger",
  description: "Review consented modelling activity for the user-experience pilot.",
};

export default async function AdminAnalyticsPage() {
  await requireStudioAdmin();
  return <AuthGate><ResearchConsole analytics /></AuthGate>;
}
