import type { Metadata } from "next";

import { AuthScreen } from "@/components/auth/auth-screen";

export const metadata: Metadata = {
  title: "Sign in | Nodal",
  description: "Sign in to use Nodal projects and collaborative modelling.",
};

export default function SignInPage() {
  return <AuthScreen />;
}
