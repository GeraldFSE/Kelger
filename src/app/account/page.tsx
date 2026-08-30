import type { Metadata } from "next";

import { AccountSettings } from "@/components/auth/account-settings";
import { AuthGate } from "@/components/auth/auth-gate";

export const metadata: Metadata = {
  title: "Account | Nodal",
  description: "Manage your Nodal account and sign-in details.",
};

export default function AccountPage() {
  return <AuthGate><AccountSettings /></AuthGate>;
}
