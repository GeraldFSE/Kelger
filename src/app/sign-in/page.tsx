import type { Metadata } from "next";

import { AuthScreen } from "@/components/auth/auth-screen";

export const metadata: Metadata = {
  title: "Sign in | Kelger",
  description: "Sign in to use Kelger projects and collaborative modelling.",
};

export default function SignInPage() {
  return <AuthScreen />;
}
