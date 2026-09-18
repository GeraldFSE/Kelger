import type { Metadata } from "next";

import { redirect } from "next/navigation";
import { requireStudioAdmin } from "@/lib/admin-server";

export const metadata: Metadata = {
  title: "Account analytics | Kelger",
  description: "Review local project and modelling activity.",
};

export default async function AccountAnalyticsPage() {
  await requireStudioAdmin();
  redirect("/admin/analytics");
}
