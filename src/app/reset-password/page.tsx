import type { Metadata } from "next";
import { Suspense } from "react";

import { ResetPasswordScreen } from "@/components/auth/reset-password-screen";

export const metadata: Metadata = {
  title: "Reset password | Kelger",
  description: "Set a new password for your Kelger account.",
};

export default function ResetPasswordPage() {
  return <Suspense fallback={<div className="auth-loading">Loading password reset</div>}><ResetPasswordScreen /></Suspense>;
}
