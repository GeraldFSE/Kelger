"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SimulationSection } from "@/components/studio/simulation-section";
import { EstimationChart } from "@/components/studio/estimation-chart";
import { chartVariableOptions } from "@/lib/chart-variables";
import { listSimulationParameters } from "@/lib/simulation";
import { comparisonCsv, isEstimationStale, type EstimationResult, type EstimationSetup, type EstimationSnapshot } from "@/lib/estimation";
import { mapObservationTable, measurementUnits, parseObservationTable, prepareObservations, type Measurement, type ObservationSeries } from "@/lib/estimation-observations";
import { emptyEstimation, parseEstimationDocument, readEstimation, writeEstimation, type EstimationDocument, type ParameterDraft } from "@/lib/estimation-storage";
import { startEstimationTask } from "@/lib/estimation-client";
import type { PowellResult } from "@/lib/powell";

type Props = {
  accountId: string; projectId: string; snapshot: EstimationSnapshot; canEdit: boolean;
  onClose: () => void;
  onGetSnapshot: () => Promise<EstimationSnapshot>;
  onApply: (result: EstimationResult) => Promise<void>;
};
const uid = () => crypto.randomUUID();
const fmt = (v: number) => new Intl.NumberFormat("en", { maximumSignificantDigits: 7 }).format(v);
const emptyRow = () => ({ time: "", end: "", value: "" });
const statusCopy = { preview: "Baseline ready", converged: "Converged", limit: "Evaluation limit reached", insensitive: "Targets are insensitive to the selected parameters", failed: "Estimation failed" };
function download(name: string, content: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
}

export function ParameterEstimationDialog({ accountId, projectId, snapshot, canEdit, onClose, onGetSnapshot, onApply }: Props) {
  const [doc, setDoc] = useState<EstimationDocument>(emptyEstimation);
  const [ready, setReady] = useState(false), [storage, setStorage] = useState("Loading saved data…");
  const [step, setStep] = useState<0 | 1 | 2>(0), [activeId, setActiveId] = useState("");
  const [query, setQuery] = useState(""), [chosen, setChosen] = useState("");
  const [result, setResult] = useState<EstimationResult | null>(null), [error, setError] = useState("");
  const [restored, setRestored] = useState(false);
  const [busy, setBusy] = useState(false), [applying, setApplying] = useState(false), [progress, setProgress] = useState<PowellResult | null>(null), [notice, setNotice] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const cancelRef = useRef<(() => void) | null>(null), runIdRef = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null), jsonRef = useRef<HTMLInputElement>(null);
  const [table, setTable] = useState<string[][] | null>(null), [header, setHeader] = useState(true);
  const [mapping, setMapping] = useState({ time: 0, end: 1, value: 1 });
  const targets = useMemo(() => chartVariableOptions(snapshot.nodes, snapshot.edges), [snapshot.nodes, snapshot.edges]);
  const candidates = useMemo(() => listSimulationParameters(snapshot.nodes, snapshot.edges).parameters, [snapshot.nodes, snapshot.edges]);
  const active = doc.series.find(s => s.id === activeId) ?? doc.series[0];
  const target = targets.find(t => t.id === active?.targetId);
  const interval = active?.measurement === "total" || active?.measurement === "average";
  const setup: EstimationSetup = useMemo(() => ({ series: doc.series, parameters: doc.parameters.map(p => ({ id: p.id, start: Number(p.start), min: Number(p.min), max: Number(p.max) })), options: { maxEvaluations: Number(doc.options.maxEvaluations), parameterTolerance: Number(doc.options.parameterTolerance), errorTolerance: Number(doc.options.errorTolerance) } }), [doc]);
  const validation = useMemo(() => prepareObservations(doc.series, targets, snapshot.settings), [doc.series, targets, snapshot.settings]);
  const stale = result ? isEstimationStale(result, snapshot, setup) : false;
  const activeComparison = result?.comparisons.find(c => c.id === active?.id);

  useEffect(() => {
    let live = true;
    void readEstimation(accountId, projectId).then(saved => { if (live) { if (saved) { setDoc(saved); if (saved.result) { setResult(saved.result); setRestored(true); } } setStorage("Saved on this device"); setReady(true); } }).catch(() => { if (live) { setReady(true); setStorage("Device storage unavailable. Export your setup to keep it."); } });
    return () => { live = false; cancelRef.current?.(); runIdRef.current = null; };
  }, [accountId, projectId]);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    void writeEstimation(accountId, projectId, doc).then(() => { if (live) setStorage("Saved on this device"); }).catch(() => { if (live) setStorage("Could not save on this device. Export your setup."); });
    return () => { live = false; };
  }, [doc, ready, accountId, projectId]);
  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const timer = setInterval(() => setElapsed((Date.now() - start) / 1000), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  function updateSeries(patch: Partial<ObservationSeries>) {
    setDoc(d => ({ ...d, series: d.series.map(s => s.id === active?.id ? { ...s, ...patch } : s) }));
  }
  function addSeries() {
    const t = targets.find(t => t.id === chosen) ?? targets.find(t => t.kind === "stock") ?? targets[0];
    if (!t) return;
    const s: ObservationSeries = { id: uid(), targetId: t.id, measurement: t.kind === "flow" ? "rate" : "point", units: t.units ?? "", rows: [emptyRow()], weight: "1", scale: "" };
    setDoc(d => ({ ...d, series: [...d.series, s] })); setActiveId(s.id); setChosen("");
  }
  function loadTable(text: string, hasHeader = true) {
    try { const parsed = parseObservationTable(text); setTable(parsed); setHeader(hasHeader); setMapping({ time: 0, end: 1, value: interval ? 2 : 1 }); setError(""); }
    catch (e) { setError((e as Error).message); }
  }
  function importRows() {
    if (!table || !active) return;
    try {
      const rows = mapObservationTable(table, { time: mapping.time, value: mapping.value, ...(interval ? { end: mapping.end } : {}) }, header);
      const candidate = { ...active, rows };
      const checked = prepareObservations([candidate], targets, snapshot.settings);
      if (checked.errors.length) throw new Error(checked.errors[0].message);
      updateSeries({ rows }); setTable(null); setError("");
    } catch (e) { setError((e as Error).message); }
  }
  function cancel() {
    cancelRef.current?.(); cancelRef.current = null; runIdRef.current = null; setBusy(false); setNotice("Estimation cancelled. Your data and settings are kept.");
  }
  async function run(preview: boolean) {
    setError(""); setNotice("");
    if (validation.errors.length) { setError(validation.errors[0].message); setStep(0); return; }
    if (!preview && (!doc.parameters.length || doc.parameters.some(p => !p.start.trim() || !p.min.trim() || !p.max.trim() || !candidates.some(c => c.id === p.id)))) { setError("Select numeric parameters and enter their starting values and bounds."); return; }
    cancelRef.current?.(); const id = uid(); runIdRef.current = id; setBusy(true); setProgress(null); setElapsed(0);
    try {
      const confirmed = await onGetSnapshot();
      if (runIdRef.current !== id) return;
      cancelRef.current = startEstimationTask({ id, input: { snapshot: confirmed, setup }, preview }, message => {
        if (runIdRef.current !== message.id) return;
        if (message.type === "progress") { setProgress(message.progress); return; }
        setBusy(false); cancelRef.current = null; runIdRef.current = null;
        if (message.type === "error") { setError(message.message); return; }
        setResult(message.result); setRestored(false); setDoc(d => ({ ...d, snapshot: confirmed, result: message.result }));
        if (!preview) setStep(2);
        setNotice(preview ? "Baseline comparison ready." : "Parameter estimation complete.");
      });
    } catch (e) { if (runIdRef.current === id) { setError((e as Error).message); setBusy(false); runIdRef.current = null; } }
  }
  async function apply() {
    if (!result || stale || restored || !canEdit) return;
    setApplying(true); setError("");
    try { await onApply(result); setNotice("Estimated parameters applied. Use Undo in the editor to restore the previous values."); }
    catch (e) { setError((e as Error).message); }
    finally { setApplying(false); }
  }
  function toggleParameter(id: string) {
    const p = candidates.find(p => p.id === id)!;
    const span = Math.max(Math.abs(p.value), 1);
    setDoc(d => ({ ...d, parameters: d.parameters.some(p => p.id === id) ? d.parameters.filter(p => p.id !== id) : [...d.parameters, { id, start: String(p.value), min: String(p.value - span), max: String(p.value + span) }] }));
  }
  function patchParameter(id: string, patch: Partial<ParameterDraft>) { setDoc(d => ({ ...d, parameters: d.parameters.map(p => p.id === id ? { ...p, ...patch } : p) })); }

  return <Dialog open onOpenChange={open => { if (!open && !applying) { cancel(); onClose(); } }}>
    <DialogContent className="estimation-dialog">
      <header className="estimation-header"><div><span className="eyebrow">Model calibration · Powell</span><DialogTitle>Estimate parameters</DialogTitle><DialogDescription>Fit your model to observed stocks, variables and flows.</DialogDescription></div><Button variant="ghost" size="sm" disabled={applying} onClick={() => { cancel(); onClose(); }}>Close</Button></header>
      <nav className="estimation-steps" aria-label="Estimation steps">{(["Observed data", "Parameters", "Results"] as const).map((label, i) => <Button key={label} variant={step === i ? "dark" : "ghost"} size="sm" aria-current={step === i ? "step" : undefined} disabled={busy || applying || !ready || (i === 2 && !result)} onClick={() => setStep(i as 0 | 1 | 2)}>{i + 1}. {label}</Button>)}</nav>
      <div className="estimation-body" aria-busy={!ready || busy || applying}>
        {error ? <p role="alert" className="estimation-error">{error}</p> : null}
        <p className="estimation-hint">Time window: {snapshot.settings.initialTime}–{snapshot.settings.finalTime} {snapshot.settings.timeUnit} · Step {snapshot.settings.timeStep}</p>
        {stale ? <p className="estimation-error" role="status">The model, observations or settings changed. Run again before applying these results.</p> : null}
        {restored ? <p className="estimation-hint" role="status">Saved result restored for inspection. Run estimation again before applying parameters.</p> : null}
        {step === 0 ? <div className="estimation-data-layout">
          <aside className="estimation-series"><h3>Observed series</h3>
            {doc.series.map(s => <Button key={s.id} size="sm" variant={s.id === active?.id ? "dark" : "ghost"} aria-pressed={s.id === active?.id} onClick={() => setActiveId(s.id)} disabled={busy}>{targets.find(t => t.id === s.targetId)?.label ?? "Missing target"}<small>{s.measurement}</small></Button>)}
            <Label htmlFor="estimation-search">Find a model element</Label><Input id="estimation-search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search stocks, variables, flows" disabled={busy} />
            <Label htmlFor="estimation-target">Model element</Label><select id="estimation-target" value={chosen} onChange={e => setChosen(e.target.value)} disabled={busy} className="simulation-select"><option value="">Choose a target</option>{(["stock", "variable", "flow"] as const).map(kind => <optgroup key={kind} label={kind === "stock" ? "Stocks" : kind === "flow" ? "Flows" : "Variables"}>{targets.filter(t => t.kind === kind && t.label.toLowerCase().includes(query.toLowerCase())).map(t => <option key={t.id} value={t.id}>{t.label}{t.units ? ` · ${t.units}` : ""}</option>)}</optgroup>)}</select>
            <Button size="sm" variant="secondary" disabled={busy || !targets.length || doc.series.length >= 100} onClick={addSeries}><Plus size={14} />Add series</Button>
          </aside>
          <section className="estimation-series-body">
            {!active ? <div className="estimation-empty"><h3>Add observed data</h3><p>Choose a stock, variable or flow. Enter measured values against time, or import a table.</p></div> : <>
              <div className="estimation-series-heading"><h3>{target?.label ?? "Missing target"} <small>{target?.kind}</small></h3><Button size="sm" variant="ghost" aria-label="Remove observed series" disabled={busy} onClick={() => { setDoc(d => ({ ...d, series: d.series.filter(s => s.id !== active.id) })); setActiveId(""); }}><Trash2 size={14} />Remove</Button></div>
              {!target ? <><Label htmlFor="estimation-repair-target">Replace missing target</Label><select id="estimation-repair-target" className="simulation-select" value="" disabled={busy} onChange={e => { const next = targets.find(t => t.id === e.target.value); if (next) updateSeries({ targetId: next.id, units: next.units ?? "", measurement: next.kind === "flow" ? "rate" : "point" }); }}><option value="">Choose a model element</option>{targets.map(t => <option key={t.id} value={t.id}>{t.label} · {t.kind}</option>)}</select></> : null}
              <Label htmlFor="estimation-measurement">Measurement</Label><select id="estimation-measurement" className="simulation-select" disabled={busy || !target} value={active.measurement} onChange={e => { try { const measurement = e.target.value as Measurement; updateSeries({ measurement, units: measurementUnits(target!, measurement) }); setError(""); } catch (e) { setError((e as Error).message); } }}>{target?.kind === "flow" ? <><option value="rate">Rate at a time</option><option value="total">Total over an interval</option><option value="average">Average rate over an interval</option></> : <option value="point">Value at a time</option>}</select>
              <p className="estimation-hint">{interval ? "Enter the start and end of each measured period." : "Enter the time each measurement was taken."} Values use {active.units || "the model’s unspecified units"}. Blank values are skipped.</p>
              <div className="estimation-actions"><Button size="sm" variant="secondary" disabled={busy} onClick={() => fileRef.current?.click()}><Upload size={14} />Import CSV</Button><Button size="sm" variant="ghost" onClick={() => download("observations-template.csv", interval ? "Start,End,Observed\n" : "Time,Observed\n", "text/csv")}>Download template</Button></div>
              <input hidden ref={fileRef} type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" aria-label="Import observation table" onChange={async e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) { if (file.size > 2_000_000) setError("Use a data file smaller than 2 MB."); else loadTable(await file.text()); } }} />
              <div className="estimation-table-wrap" onPaste={e => { const text = e.clipboardData.getData("text"); if (text.includes("\t") || text.includes("\n")) { e.preventDefault(); loadTable(text, false); } }}>
                <table className="estimation-table"><caption className="sr-only">Observed values for {target?.label}</caption><thead><tr><th>{interval ? "Start" : "Time"} ({snapshot.settings.timeUnit})</th>{interval ? <th>End ({snapshot.settings.timeUnit})</th> : null}<th>Observed ({active.units || "value"})</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{active.rows.map((row, i) => <tr key={i}>{(["time", ...(interval ? ["end"] : []), "value"] as Array<"time" | "end" | "value">).map(field => {
                  const issue = validation.errors.find(e => e.seriesId === active.id && e.row === i && e.field === field);
                  return <td key={field}><Input aria-label={`${field === "value" ? "Observed value" : field === "end" ? "End time" : "Time"} row ${i + 1}`} inputMode="decimal" value={row[field]} disabled={busy} aria-invalid={!!issue} aria-describedby={issue ? `observation-${active.id}-${i}-${field}` : undefined} onChange={e => updateSeries({ rows: active.rows.map((r, index) => index === i ? { ...r, [field]: e.target.value } : r) })} />{issue ? <small id={`observation-${active.id}-${i}-${field}`} className="estimation-field-error">{issue.message}</small> : null}</td>;
                })}<td><Button size="sm" variant="ghost" disabled={busy} aria-label={`Delete row ${i + 1}`} onClick={() => updateSeries({ rows: active.rows.filter((_, index) => index !== i) })}><Trash2 size={14} /></Button></td></tr>)}</tbody></table>
              </div>
              <Button size="sm" variant="ghost" disabled={busy || active.rows.length >= 10000} onClick={() => updateSeries({ rows: [...active.rows, emptyRow()] })}><Plus size={14} />Add row</Button>
              <p className="estimation-hint">Paste a table into a cell to map its columns. Observations are comparison data; they do not replace model equations.</p>
              {validation.errors.filter(e => e.seriesId === active.id && e.row === undefined).map((e, i) => <p key={i} className="estimation-field-error">{e.message}</p>)}
              {activeComparison ? <EstimationChart comparison={activeComparison} timeUnit={snapshot.settings.timeUnit} /> : null}
            </>}
          </section>
        </div> : null}
        {step === 1 ? <section><h3>Parameters to estimate</h3><p className="estimation-hint">Select numeric constants. Other parameters stay fixed. Bounds must include the starting value. Name constants embedded inside equations before estimating them.</p>
          <div className="estimation-table-wrap"><table className="estimation-table"><caption className="sr-only">Parameter selection and bounds</caption><thead><tr><th>Estimate</th><th>Parameter / current value</th><th>Start</th><th>Minimum</th><th>Maximum</th></tr></thead><tbody>{candidates.map(p => { const selected = doc.parameters.find(s => s.id === p.id); return <tr key={p.id}><td><input type="checkbox" aria-label={`Estimate ${p.label}`} checked={!!selected} onChange={() => toggleParameter(p.id)} disabled={busy} /></td><td>{p.label}<small>{fmt(p.value)} {p.units}</small></td>{(["start", "min", "max"] as const).map(field => <td key={field}><Input aria-label={`${p.label} ${field}`} inputMode="decimal" disabled={!selected || busy} value={selected?.[field] ?? ""} onChange={e => patchParameter(p.id, { [field]: e.target.value })} /></td>)}</tr>; })}</tbody></table></div>
          {!candidates.length ? <p className="estimation-error">Add a variable with a numeric constant equation to make a parameter available.</p> : null}
          {doc.parameters.filter(p => !candidates.some(c => c.id === p.id)).map(p => <p key={p.id} className="estimation-error">Selected parameter {p.id} is no longer a constant. <Button size="sm" variant="ghost" onClick={() => setDoc(d => ({ ...d, parameters: d.parameters.filter(s => s.id !== p.id) }))}>Remove selection</Button></p>)}
          <p className="estimation-hint">A good fit does not prove a unique solution. Parameters that appear only as a product can compensate for each other; fix one or add independent observations.</p>
          <SimulationSection title="Fitting settings"><div className="estimation-settings">{([ ["maxEvaluations", "Maximum evaluations"], ["parameterTolerance", "Parameter tolerance"], ["errorTolerance", "Error tolerance"] ] as const).map(([field, label]) => <label key={field}>{label}<Input inputMode="decimal" value={doc.options[field]} disabled={busy} onChange={e => setDoc(d => ({ ...d, options: { ...d.options, [field]: e.target.value } }))} /></label>)}</div><h4>Series weights and scales</h4><p className="estimation-hint">Each series contributes its mean squared error after scaling. Automatic scale is the observations’ RMS magnitude, or 1 for all-zero data.</p>{doc.series.map(s => <div key={s.id} className="estimation-settings"><span>{targets.find(t => t.id === s.targetId)?.label ?? s.targetId}</span><label>Weight<Input aria-label={`Weight ${s.id}`} value={s.weight} disabled={busy} onChange={e => setDoc(d => ({ ...d, series: d.series.map(x => x.id === s.id ? { ...x, weight: e.target.value } : x) }))} /></label><label>Scale<Input aria-label={`Scale ${s.id}`} placeholder="Automatic" value={s.scale} disabled={busy} onChange={e => setDoc(d => ({ ...d, series: d.series.map(x => x.id === s.id ? { ...x, scale: e.target.value } : x) }))} /></label></div>)}</SimulationSection>
        </section> : null}
        {step === 2 && result ? <section>
          <div className="estimation-result-summary"><strong>{statusCopy[result.status]}</strong><span>Baseline error: {fmt(result.baselineError)}</span>{result.fittedError === undefined ? null : <span>Fitted error: {fmt(result.fittedError)}{result.baselineError > 0 ? ` · ${fmt((1 - result.fittedError / result.baselineError) * 100)}% improvement` : ""}</span>}<span>{result.evaluations} candidate evaluations · {(result.elapsedMs / 1000).toFixed(1)}s · {result.invalidEvaluations} invalid candidates</span></div>
          {result.status === "limit" ? <p className="estimation-hint">Showing the best candidate found before the limit. Convergence was not established.</p> : null}
          {result.parameters.length ? <div className="estimation-table-wrap"><table className="estimation-table"><caption>Estimated parameters</caption><thead><tr><th>Parameter</th><th>Original</th><th>Start</th><th>Estimated</th><th>Bounds</th></tr></thead><tbody>{result.parameters.map(p => <tr key={p.id}><td>{p.label}</td><td>{fmt(p.original)}</td><td>{fmt(p.start)}</td><td>{fmt(p.estimated)}{Math.min(p.estimated - p.min, p.max - p.estimated) <= (p.max - p.min) * 0.001 ? <small>Near bound</small> : null}</td><td>{fmt(p.min)}–{fmt(p.max)}</td></tr>)}</tbody></table></div> : null}
          {result.comparisons.map(c => <section key={c.id} className="estimation-comparison"><EstimationChart comparison={c} timeUnit={result.snapshot.settings.timeUnit} /><p className="estimation-hint">RMSE: baseline {fmt(c.baselineRmse)}{c.fittedRmse === undefined ? "" : ` · fitted ${fmt(c.fittedRmse)}`} {c.units} · Weight {fmt(c.weight)} · Scale {fmt(c.scale)}</p><SimulationSection title={`Prediction table · ${c.target.label}`}><div className="estimation-table-wrap"><table className="estimation-table"><thead><tr><th>Time</th><th>Observed</th><th>Baseline</th><th>Fitted</th><th>Residual</th></tr></thead><tbody>{c.observations.map((o, i) => <tr key={i}><td>{fmt(o.time)}{o.end === undefined ? "" : `–${fmt(o.end)}`}</td><td>{fmt(o.value)}</td><td>{fmt(o.baseline)}</td><td>{o.fitted === undefined ? "—" : fmt(o.fitted)}</td><td>{o.fitted === undefined ? "—" : fmt(o.fitted - o.value)}</td></tr>)}</tbody></table></div></SimulationSection></section>)}
          <div className="estimation-actions"><Button size="sm" variant="secondary" onClick={() => download("estimated-parameters.json", JSON.stringify({ parameters: result.parameters, status: result.status, modelRevision: result.snapshot.revision }, null, 2))}>Export parameters</Button><Button size="sm" variant="secondary" onClick={() => download("estimation-comparison.csv", comparisonCsv(result), "text/csv")}>Export comparison</Button><Button size="sm" disabled={busy || applying || stale || restored || !canEdit || !result.parameters.length || result.status === "insensitive"} onClick={() => void apply()}>{applying ? "Applying…" : "Apply estimated parameters"}</Button></div>
          {!canEdit ? <p className="estimation-hint">You can inspect and export fits. Editing this project requires permission.</p> : null}
        </section> : null}
        {busy ? <div className="estimation-progress" role="status"><span>Running {progress ? "Powell estimation" : "simulation"}… · {elapsed.toFixed(0)}s</span>{progress ? <span>{progress.evaluations} / {doc.options.maxEvaluations} evaluations · Best error {Number.isFinite(progress.error) ? fmt(progress.error) : "No valid candidate yet"}</span> : null}<Button size="sm" variant="secondary" onClick={cancel}>Cancel estimation</Button></div> : null}
        {notice ? <p role="status" className="estimation-hint">{notice}</p> : null}
      </div>
      <footer className="estimation-footer"><div><small role="status">{storage}</small><div className="estimation-actions"><Button size="sm" variant="ghost" disabled={!ready || busy} onClick={() => download("estimation.json", JSON.stringify({ ...doc, snapshot: result?.snapshot ?? snapshot }, null, 2))}>Export setup</Button><Button size="sm" variant="ghost" disabled={!ready || busy} onClick={() => jsonRef.current?.click()}>Import setup</Button></div></div><div className="estimation-actions"><Button size="sm" variant="secondary" disabled={!ready || busy || applying || !doc.series.length} onClick={() => void run(true)}>Compare baseline</Button>{step === 0 ? <Button size="sm" disabled={!ready || busy || !doc.series.length} onClick={() => { if (validation.errors.length) setError(validation.errors[0].message); else { setStep(1); setError(""); } }}>Continue</Button> : <Button size="sm" disabled={!ready || busy || applying} onClick={() => void run(false)}>{result?.parameters.length ? "Run again" : "Run estimation"}</Button>}</div></footer>
      <input hidden ref={jsonRef} type="file" accept="application/json,.json" aria-label="Import estimation setup" onChange={async e => { const file = e.target.files?.[0]; e.target.value = ""; if (!file) return; try { if (file.size > 20_000_000) throw new Error("Use an estimation file smaller than 20 MB."); const imported = parseEstimationDocument(JSON.parse(await file.text())); setDoc(imported); setResult(null); setStep(0); setError(""); setNotice("Setup imported. Results must be recomputed against this project before applying."); } catch (e) { setError((e as Error).message); } }} />
      <Dialog open={!!table} onOpenChange={open => { if (!open) setTable(null); }}><DialogContent className="estimation-import-dialog"><DialogTitle>Map observation columns</DialogTitle><DialogDescription>Preview the data, choose columns, then import into this series.</DialogDescription>{table ? <><label className="estimation-check"><input type="checkbox" checked={header} onChange={e => setHeader(e.target.checked)} />First row contains headings</label>{(["time", ...(interval ? ["end"] : []), "value"] as Array<keyof typeof mapping>).map(field => <label key={field}>{field === "time" ? "Time / start column" : field === "end" ? "End column" : "Observed value column"}<select className="simulation-select" aria-label={`Import ${field} column`} value={mapping[field]} onChange={e => setMapping(m => ({ ...m, [field]: Number(e.target.value) }))}>{Array.from({ length: Math.max(...table.slice(0, 5).map(r => r.length)) }, (_, i) => <option key={i} value={i}>{header ? table[0][i] || `Column ${i + 1}` : `Column ${i + 1}`}</option>)}</select></label>)}<div className="estimation-table-wrap"><table className="estimation-table"><tbody>{table.slice(0, 5).map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell || "—"}</td>)}</tr>)}</tbody></table></div>{error ? <p role="alert" className="estimation-error">{error}</p> : null}<Button onClick={importRows}>Import rows</Button></> : null}</DialogContent></Dialog>
    </DialogContent>
  </Dialog>;
}
