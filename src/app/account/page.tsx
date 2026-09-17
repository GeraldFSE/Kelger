import type { Metadata } from "next";

import { AccountSettings } from "@/components/auth/account-settings";
import { AuthGate } from "@/components/auth/auth-gate";

export const metadata: Metadata = {
  title: "Account | Kelger",
  description: "Manage your Kelger account and sign-in details.",
};

export default function AccountPage() {
  return <AuthGate><AccountSettings /></AuthGate>;
}
