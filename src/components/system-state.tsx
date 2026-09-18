import type { ReactNode } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/brand-mark";

type SystemStateProps = {
  code: string;
  label: string;
  title: string;
  message: string;
  actions?: ReactNode;
};

export function SystemState({ code, label, title, message, actions }: SystemStateProps) {
  return (
    <div className="system-state-shell">
      <header className="system-state-header">
        <Link className="brand-lockup" href="/" aria-label="Kelger home">
          <span className="brand-mark" aria-hidden="true"><BrandMark /></span>
          <span className="brand-kicker">KELGER</span>
        </Link>
        <span className="system-state-index">{code}</span>
      </header>
      <main className="system-state-main" id="main-content">
        <div className="system-state-code" aria-hidden="true">{code}</div>
        <div className="system-state-copy">
          <p className="eyebrow"><span className="eyebrow-dot" />{label}</p>
          <h1>{title}</h1>
          <p className="system-state-message">{message}</p>
          <div className="system-state-actions">
            {actions ?? (
              <>
                <Button asChild variant="dark" size="sm"><Link href="/studio">Open studio</Link></Button>
                <Button asChild variant="secondary" size="sm"><Link href="/">Back home</Link></Button>
              </>
            )}
          </div>
        </div>
      </main>
      <footer className="system-state-footer">
        <span>Kelger · Systems Thinking</span>
        <span>Quiet tools for visible systems</span>
      </footer>
    </div>
  );
}
