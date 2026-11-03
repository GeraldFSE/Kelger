import type { Metadata } from "next";

import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Admin | Kelger",
  description: "Kelger administration.",
};

export default function AdminAnalyticsPage(): never {
  redirect("/admin");
}
