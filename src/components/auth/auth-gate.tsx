"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

import { useAuth } from "@/app/providers";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { loading, user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (loading || user) return;
    const next = `${window.location.pathname}${window.location.search}`;
    router.replace(`/sign-in?next=${encodeURIComponent(next)}`);
  }, [loading, pathname, router, user]);

  if (loading) return <div className="auth-loading">Checking your sign-in</div>;
  if (!user) return <div className="auth-loading">Redirecting to sign-in</div>;
  return children;
}
