import type { Metadata } from "next";

import { AdminAnalytics } from "@/components/analytics/admin-analytics";
import { AuthGate } from "@/components/auth/auth-gate";

export const metadata: Metadata = {
  title: "Study analytics | Nodal",
  description: "Review local study routing and modelling activity.",
};

export default function AdminAnalyticsPage() {
  return <AuthGate><AdminAnalytics /></AuthGate>;
}
