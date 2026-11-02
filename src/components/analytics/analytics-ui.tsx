import Link from "next/link";

import { cn } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function AccountTabs({ active }: { active: "account" | "analytics" }) {
  return (
    <nav className="analytics-tabs" aria-label="Account navigation">
      <Link aria-current={active === "account" ? "page" : undefined} className={cn(active === "account" && "is-active")} href="/account">Account</Link>
      <Link aria-current={active === "analytics" ? "page" : undefined} className={cn(active === "analytics" && "is-active")} href="/account/analytics">Analytics</Link>
    </nav>
  );
}

export function AdminTabs({ active, onChange, children }: { active: "admin" | "analytics"; onChange: (value: string) => void; children: React.ReactNode }) {
  return (
    <Tabs value={active} onValueChange={onChange} className="space-y-0">
      <TabsList aria-label="Administration sections" className="w-full">
        <TabsTrigger value="admin">Administration</TabsTrigger>
        <TabsTrigger value="analytics">Analytics</TabsTrigger>
      </TabsList>
      {children}
    </Tabs>
  );
}

export function AnalyticsMetric({ label, value, detail }: { label: string; value: string | number; detail: string }) {
  return (
    <article className="admin-activity-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

export function AnalyticsBar({ label, value, total, detail }: { label: string; value: number; total: number; detail: string }) {
  const percentage = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="analytics-bar-row">
      <div className="analytics-bar-copy">
        <strong>{label}</strong>
        <span>{detail}</span>
      </div>
      <div className="analytics-bar-track" aria-hidden="true"><span style={{ width: `${percentage}%` }} /></div>
      <span className="analytics-bar-value">{value}</span>
    </div>
  );
}

export function AnalyticsPanel({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }) {
  return (
    <section className="analytics-panel" aria-labelledby={`analytics-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
      <div className="analytics-panel-heading">
        <span className="eyebrow">{eyebrow}</span>
        <h2 id={`analytics-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>{title}</h2>
      </div>
      {children}
    </section>
  );
}
