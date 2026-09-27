"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Keeps controls mounted so collapsing a section does not discard draft values. */
export function SimulationSection({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section className="t-acc simulation-section" data-open={open}>
      <h3 className="simulation-section-title">
        <Button id={`${id}-trigger`} type="button" variant="ghost" className="t-acc-head" aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => setOpen(!open)}>
          {title}<ChevronDown className="t-acc-chevron" size={16} aria-hidden="true" />
        </Button>
      </h3>
      <div id={`${id}-panel`} className="t-acc-panel" role="region" aria-labelledby={`${id}-trigger`} aria-hidden={!open} inert={!open}>
        <div className="t-acc-panel-inner"><div className="simulation-section-content">{children}</div></div>
      </div>
    </section>
  );
}
