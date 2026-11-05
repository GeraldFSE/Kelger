"use client";

import { useRef, useState, type ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { normalizeIdentifier } from "@/lib/sim-model";
import { missingEquationInputs, type Cause } from "@/lib/equation-causes";

/** Vensim-style equation editor chrome: name and units rows, an "=" equation block and a Causes column. */
export function EquationEditor({ idPrefix, name, nameLabel = "Variable name", hideName = false, equationLabel, equationDetails, onNameChange, unitsField, prefix, equation, placeholder, onEquationChange, onEquationCommit, equationHelp, equationIssues = [], causes, showCauses = true, children }: { idPrefix: string; name: string; nameLabel?: string; hideName?: boolean; equationLabel?: string; equationDetails?: ReactNode; onNameChange: (label: string) => void; unitsField: ReactNode; prefix: string; equation: string; placeholder?: string; onEquationChange: (value: string) => void; onEquationCommit: () => void; equationHelp?: ReactNode; equationIssues?: string[]; causes: Cause[]; showCauses?: boolean; children?: ReactNode }) {
  const [nameDraft, setNameDraft] = useState(name);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpDismissed, setHelpDismissed] = useState(false);
  const equationRef = useRef<HTMLTextAreaElement>(null);
  const inputsRef = useRef<HTMLDivElement>(null);
  const missingInputs = new Set(missingEquationInputs(equation, causes));
  const roleLabel: Record<Cause["role"], string> = { self: "this variable", stock: "this stock", inflow: "inflow", outflow: "outflow", input: "connected input", reference: "", unknown: "not in the model" };

  /** Insert the displayed name when it is readable syntax; retain aliases for punctuation-bearing labels. */
  const inputName = (cause: Cause) => /^[a-z_][a-z_0-9]*(?:\s+[a-z_0-9]+)*$/i.test(cause.label.trim())
    ? cause.label.trim().replace(/\s+/g, " ") : normalizeIdentifier(cause.label) || normalizeIdentifier(cause.id ?? "");

  /** Inserts the input at the caret, padded with spaces where needed. */
  function insertCause(cause: Cause) {
    const identifier = inputName(cause);
    if (!identifier) return;
    const field = equationRef.current;
    // Input insertion is part of editing: keep the draft and its selection until the user leaves.
    const current = field?.value ?? equation;
    const start = field?.selectionStart ?? current.length;
    const end = field?.selectionEnd ?? current.length;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const text = `${before && !/[\s(]$/.test(before) ? " " : ""}${identifier}${after && !/^[\s)]/.test(after) ? " " : ""}`;
    const next = before + text + after;
    onEquationChange(next);
    requestAnimationFrame(() => { if (!field) return; field.focus(); const caret = before.length + text.length; field.setSelectionRange(caret, caret); });
  }
  return (
    <div className="equation-editor">
      {!hideName ? <div className="equation-editor-row">
        <label htmlFor={`${idPrefix}-name`}>{nameLabel}</label>
        <Input id={`${idPrefix}-name`} value={nameDraft} maxLength={80} onChange={(event) => setNameDraft(event.target.value)} onBlur={() => { const next = nameDraft.trim(); if (next && next !== name) onNameChange(next); else setNameDraft(name); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} />
      </div> : null}
      <div className="equation-editor-row">
        <span className="equation-editor-row-label">Units</span>
        <div>{unitsField}</div>
      </div>
      <div className={cn("equation-editor-body", !showCauses && "equation-editor-body--single")} onBlur={(event) => {
        const isEquationControl = (target: EventTarget | null) => target === equationRef.current || (target instanceof Node && Boolean(inputsRef.current?.contains(target)));
        if (isEquationControl(event.target) && !isEquationControl(event.relatedTarget)) onEquationCommit();
      }}>
        <div className="equation-editor-main">
          <div className="equation-editor-heading">
            <label className={equationLabel ? "equation-editor-label" : "equation-editor-prefix"} htmlFor={`${idPrefix}-equation`}>{equationLabel ?? prefix}</label>
            {equationDetails ? <span className="t-tt-wrap equation-help-tooltip" data-open={helpOpen} data-dismissed={helpDismissed} onMouseLeave={() => setHelpDismissed(false)} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setHelpOpen(false); setHelpDismissed(true); } }}>
              <Button type="button" variant="ghost" size="icon" className="t-tt-trigger equation-help-button" aria-label="Equation syntax and examples" aria-describedby={`${idPrefix}-examples`} aria-expanded={helpOpen} onClick={() => { setHelpOpen(!helpOpen); setHelpDismissed(helpOpen); }} onBlur={() => { setHelpOpen(false); setHelpDismissed(false); }}><CircleHelp size={15} aria-hidden="true" /></Button>
              <span className="t-tt" id={`${idPrefix}-examples`} role="tooltip">{equationDetails}</span>
            </span> : null}
          </div>
          <Textarea ref={equationRef} id={`${idPrefix}-equation`} className="equation-editor-input" value={equation} placeholder={placeholder} rows={3} spellCheck={false} onChange={(event) => onEquationChange(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.blur(); } }} aria-describedby={`${idPrefix}-equation-help`} />
          {!equationLabel && prefix.endsWith("(") ? <span className="equation-editor-suffix" aria-hidden="true">)</span> : null}
          {equationIssues.length ? <p className="inspector-field-error" role="alert">{equationIssues[0]}</p> : null}
          <div id={`${idPrefix}-equation-help`} className="inspector-field-help">{equationHelp}</div>
          {children}
        </div>
        {showCauses ? <div ref={inputsRef} className="equation-editor-causes" aria-label="Equation inputs">
          <span className="equation-editor-causes-title">Inputs <span className="equation-input-hint">· click to insert</span></span>
          {causes.length ? <ul>{causes.map((cause, index) => <li key={`${cause.role}:${cause.id ?? cause.label}`}>
            {cause.role === "unknown"
              ? <span className="equation-editor-cause is-unknown">{cause.label}</span>
              : <button type="button" className={cn("equation-editor-cause", missingInputs.has(cause) && "is-missing")} aria-describedby={missingInputs.has(cause) ? `${idPrefix}-missing-input-${index}` : undefined} title={`Insert ${inputName(cause)} into the equation`} onPointerDown={(event) => { if (event.button === 0) event.preventDefault(); }} onClick={() => insertCause(cause)}>{cause.label}</button>}
            {missingInputs.has(cause) ? <small id={`${idPrefix}-missing-input-${index}`} className="equation-input-missing"> · Not used in equation</small> : roleLabel[cause.role] ? <small> · {roleLabel[cause.role]}</small> : null}
          </li>)}</ul> : <p className="inspector-field-help">Nothing yet. Names used in the equation appear here.</p>}
        </div> : null}
      </div>
    </div>
  );
}
