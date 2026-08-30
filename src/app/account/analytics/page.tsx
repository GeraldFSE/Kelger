import type { Metadata } from "next";

import { AccountAnalytics } from "@/components/analytics/account-analytics";
import { AuthGate } from "@/components/auth/auth-gate";

export const metadata: Metadata = {
  title: "Account analytics | Nodal",
  description: "Review local project and modelling activity.",
};

export default function AccountAnalyticsPage() {
  return <AuthGate><AccountAnalytics /></AuthGate>;
}
