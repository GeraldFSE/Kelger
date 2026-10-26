"use client";

import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChartVariable } from "@/lib/chart-variables";

export function ChartVariablePicker({ options, selectedIds, onChange }: {
  options: ChartVariable[];
  selectedIds: string[];
  onChange: (ids: string[] | null) => void;
}) {
  const groups: Array<[ChartVariable["kind"], string]> = [["stock", "Stocks"], ["flow", "Flows"], ["variable", "Variables"]];
  const stockIds = options.filter(option => option.kind === "stock").map(option => option.id);
  const stocksOnly = selectedIds.length === stockIds.length && selectedIds.every(id => stockIds.includes(id));
  const toggle = (id: string) => onChange(selectedIds.includes(id)
    ? selectedIds.filter(selected => selected !== id)
    : [...selectedIds, id]);

  return <details className="chart-variable-accordion">
    <summary>
      <span className="chart-variable-accordion-title">Variables to graph</span>
      <span className="chart-variable-accordion-count">{selectedIds.length} of {options.length} selected</span>
      <ChevronDown className="chart-variable-accordion-caret" aria-hidden="true" size={16} />
    </summary>
    <div className="chart-variable-picker" role="group" aria-label="Variables to graph">
      <div className="chart-variable-groups">
        {groups.map(([kind, title]) => options.some(option => option.kind === kind) ? (
          <div key={kind} className="chart-variable-group" role="group" aria-label={title}>
            <span className="chart-variable-group-title">{title}</span>
            {options.filter(option => option.kind === kind).map(option => (
              <label key={option.id} className="chart-variable-option">
                <input type="checkbox" checked={selectedIds.includes(option.id)} onChange={() => toggle(option.id)} />
                <span>{option.label}{option.units ? <small> {option.units}</small> : null}</span>
              </label>
            ))}
          </div>
        ) : null)}
      </div>
      <div className="chart-variable-actions">
        <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)} disabled={stocksOnly}>Stocks only</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => onChange([])} disabled={!selectedIds.length}>Clear</Button>
      </div>
    </div>
  </details>;
}
