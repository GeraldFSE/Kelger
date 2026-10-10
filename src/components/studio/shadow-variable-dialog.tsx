"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { ShadowTarget } from "@/lib/shadow-variables";

const KIND_LABEL: Record<ShadowTarget["kind"], string> = { stock: "Stock", variable: "Variable", builtin: "Built-in" };

/**
 * Vensim's shadow-variable picker: choose an existing stock or variable (or
 * Time) to place again as a grey `<Name>` so its arrows stay short.
 */
export function ShadowVariableDialog({ open, targets, onPick, onClose }: { open: boolean; targets: ShadowTarget[]; onPick: (target: ShadowTarget) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? targets.filter((target) => target.label.toLowerCase().includes(needle)) : targets;
  }, [query, targets]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) { setQuery(""); onClose(); } }}>
      <DialogContent aria-describedby="shadow-variable-description" className="shadow-variable-dialog">
        <DialogHeader>
          <DialogTitle>Add hidden variable</DialogTitle>
          <DialogDescription id="shadow-variable-description">
            Place a grey copy of a variable that already exists, such as Time, so you can draw its arrows without crossing the diagram. It has no equation of its own.
          </DialogDescription>
        </DialogHeader>
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && matches.length === 1) { event.preventDefault(); setQuery(""); onPick(matches[0]); }
          }}
          placeholder="Find a variable"
          aria-label="Find a variable to show"
          autoFocus
        />
        {matches.length ? (
          <ul className="shadow-variable-list" aria-label="Variables you can show">
            {matches.map((target) => (
              <li key={target.id}>
                <button type="button" className="shadow-variable-option" onClick={() => { setQuery(""); onPick(target); }}>
                  <span className="shadow-variable-option-name">&lt;{target.label}&gt;</span>
                  <span className="shadow-variable-option-kind">{KIND_LABEL[target.kind]}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="shadow-variable-empty" role="status">No variable matches “{query.trim()}”. Add the variable first, then show it here.</p>
        )}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => { setQuery(""); onClose(); }}>Cancel</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
