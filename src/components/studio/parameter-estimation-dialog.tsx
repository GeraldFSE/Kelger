"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SimulationSection } from "@/components/studio/simulation-section";
import { EstimationChart } from "@/components/studio/estimation-chart";
import { chartVariableOptions } from "@/lib/chart-variables";
import { listSimulationParameters } from "@/lib/simulation";
import { ESTIMATION_ALGORITHM_VERSION, isEstimationStale, prepareEstimationObservations, type EstimationResult, type EstimationSnapshot } from "@/lib/estimation";
import { REGRESSION_FIT_TARGET } from "@/lib/estimation-regression";
import { estimationSetupForSelection, selectedEstimationSeries } from "@/lib/estimation-setup";
import { createEstimationGraphSvg } from "@/lib/estimation-graph-export";
import { mapObservationTable, parseObservationTable, prepareObservations } from "@/lib/estimation-observations";
import { appendEstimationSetup, estimationLastFit, parseEstimationDocument, serializeEstimationSetup, type EstimationSeries, type ParameterDraft } from "@/lib/estimation-storage";
import { useEstimationWorkspace } from "@/lib/use-estimation-workspace";
import { sameEstimationResult } from "@/lib/estimation-sync";
import { startEstimationTask } from "@/lib/estimation-client";
import type { PowellResult } from "@/lib/powell";
import { downloadFile } from "@/lib/download-file";

type Props = {
  accountId: string; projectId: string; snapshot: EstimationSnapshot; canEdit: boolean;
  onClose: () => void;
  onGetSnapshot: () => Promise<EstimationSnapshot>;
  onApply: (result: EstimationResult, estimationRevision?: number) => Promise<void>;
};
const uid = () => crypto.randomUUID();
const fmt = (v: number) => new Intl.NumberFormat("en", { maximumSignificantDigits: 7 }).format(v);
const emptyRow = () => ({ time: "", end: "", value: "" });
const statusCopy = { preview: "Baseline ready", converged: "Converged", limit: "Evaluation limit reached", insensitive: "Targets are insensitive to the selected parameters", failed: "Estimation failed" };
function download(name: string, content: string, type = "application/json") {
  downloadFile(name, content, type);
}

export function ParameterEstimationDialog({ accountId, projectId, snapshot, canEdit, onClose, onGetSnapshot, onApply }: Props) {
  const { doc, setDoc, ready, storage, storageError, flushStorage, confirmStorage, retryStorage, reloadStorage } = useEstimationWorkspace(accountId, projectId, canEdit);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false), [applying, setApplying] = useState(false), [progress, setProgress] = useState<PowellResult | null>(null), [notice, setNotice] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const cancelRef = useRef<(() => void) | null>(null), runIdRef = useRef<string | null>(null);
  const jsonRef = useRef<HTMLInputElement>(null);
  const [table, setTable] = useState<string[][] | null>(null), [header, setHeader] = useState(true);
  const [mapping, setMapping] = useState({ time: 0, end: 1, value: 1 });
  const targets = useMemo(() => chartVariableOptions(snapshot.nodes, snapshot.edges), [snapshot.nodes, snapshot.edges]);
  const candidates = useMemo(() => listSimulationParameters(snapshot.nodes, snapshot.edges).parameters, [snapshot.nodes, snapshot.edges]);
  const active = selectedEstimationSeries(doc);
  const result = active?.result ?? null;
  const parameters = active?.parameters ?? [];
  const target = targets.find(t => t.id === active?.targetId);
  const interval = active?.measurement === "total" || active?.measurement === "average";
  const setup = useMemo(() => estimationSetupForSelection(doc), [doc]);
  const validation = useMemo(() => prepareEstimationObservations(setup.series, targets, snapshot.settings, setup.fitTarget), [setup.series, setup.fitTarget, targets, snapshot.settings]);
  const stale = result ? isEstimationStale(result, snapshot, setup) : false;
  const lastFit = estimationLastFit(active);

  useEffect(() => () => { cancelRef.current?.(); runIdRef.current = null; }, []);
  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const timer = setInterval(() => setElapsed((Date.now() - start) / 1000), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  function updateSeries(patch: Partial<EstimationSeries>) {
    setDoc(d => ({ ...d, series: d.series.map(s => s.id === active?.id ? { ...s, ...patch } : s) }));
  }
  function selectSeries(id: string) {
    setDoc(d => ({ ...d, options: { ...d.options, selectedSeriesId: id } }));
    setStep(0); setError(""); setNotice("");
  }
  function addSeries() {
    const t = targets.find(t => t.id === chosen) ?? targets.find(t => t.kind === "stock") ?? targets[0];
    if (!t) return;
    const s: EstimationSeries = { id: uid(), targetId: t.id, measurement: t.kind === "flow" ? "rate" : "point", units: t.units ?? "", rows: [emptyRow()], weight: "1", scale: "", parameters: [] };
    setDoc(d => ({ ...d, series: [...d.series, s], options: { ...d.options, selectedSeriesId: s.id } })); setStep(0); setChosen(""); setError(""); setNotice("");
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
      const checked = prepareObservations([{ ...candidate, weight: "1", scale: "" }], targets, snapshot.settings);
      if (checked.errors.length) throw new Error(checked.errors[0].message);
      updateSeries({ rows }); setTable(null); setError("");
    } catch (e) { setError((e as Error).message); }
  }
  function cancel() {
    cancelRef.current?.(); cancelRef.current = null; runIdRef.current = null; setBusy(false); setNotice("Estimation cancelled. Your data and settings are kept.");
  }
  async function close() { if (applying) return; cancel(); await flushStorage(); onClose(); }
  async function run() {
    setError(""); setNotice("");
    if (validation.errors.length) { setError(validation.errors[0].message); setStep(0); return; }
    if (!active || !parameters.length || parameters.some(p => !p.start.trim() || !p.min.trim() || !p.max.trim() || !candidates.some(c => c.id === p.id))) { setError("Select numeric parameters and enter their starting values and bounds."); return; }
    const seriesId = active.id;
    cancelRef.current?.(); const id = uid(); runIdRef.current = id; setBusy(true); setProgress(null); setElapsed(0);
    try {
      const confirmed = await onGetSnapshot();
      if (runIdRef.current !== id) return;
      cancelRef.current = startEstimationTask({ id, input: { snapshot: confirmed, setup }, preview: false }, message => {
        if (runIdRef.current !== message.id) return;
        if (message.type === "progress") { setProgress(message.progress); return; }
        setBusy(false); cancelRef.current = null; runIdRef.current = null;
        if (message.type === "error") { setError(message.message); return; }
        setDoc(d => ({ ...d, series: d.series.map(series => {
          if (series.id !== seriesId) return series;
          const next = { ...series, snapshot: confirmed, result: message.result };
          return { ...next, lastFit: estimationLastFit(next) };
        }) }));
        setStep(2);
        setNotice("Parameter estimation complete.");
      });
    } catch (e) { if (runIdRef.current === id) { setError((e as Error).message); setBusy(false); runIdRef.current = null; } }
  }
  async function apply() {
    if (!result || stale || !canEdit || !active) return;
    setApplying(true); setError("");
    try {
      const saved = await confirmStorage();
      if (!saved) throw new Error("Resolve the estimation sync error before applying constants.");
      const series = saved.document.series.find(series => series.id === active.id);
      const confirmedSetup = estimationSetupForSelection({ ...saved.document, options: { ...saved.document.options, selectedSeriesId: active.id } });
      if (!series?.result || !sameEstimationResult(series.result, result) || isEstimationStale(result, snapshot, confirmedSetup)) throw new Error("The shared estimation changed. Review the latest results before applying.");
      await onApply(result, saved.revision);
      setNotice("Estimated parameters applied to the shared model. Use Undo in the editor to restore the previous values.");
    }
    catch (e) { setError((e as Error).message); }
    finally { setApplying(false); }
  }
  function toggleParameter(id: string) {
    const p = candidates.find(p => p.id === id)!;
    const span = Math.max(Math.abs(p.value), 1);
    updateSeries({ parameters: parameters.some(parameter => parameter.id === id) ? parameters.filter(parameter => parameter.id !== id) : [...parameters, { id, start: String(p.value), min: String(p.value - span), max: String(p.value + span) }] });
  }
  function patchParameter(id: string, patch: Partial<ParameterDraft>) { updateSeries({ parameters: parameters.map(parameter => parameter.id === id ? { ...parameter, ...patch } : parameter) }); }

  return <Dialog open onOpenChange={open => { if (!open) void close(); }}>
    <DialogContent className="estimation-dialog">
      <header className="estimation-header"><div><span className="eyebrow">Model calibration · Powell</span><DialogTitle>Estimate parameters</DialogTitle><DialogDescription>Fit your model to the least-squares trend of observed stocks, variables and flows.</DialogDescription></div><Button variant="ghost" size="sm" disabled={applying} onClick={() => void close()}>Close</Button></header>
      <nav className="estimation-steps" aria-label="Estimation steps">{(["Observed data", "Parameters", "Results"] as const).map((label, i) => <Button key={label} variant={step === i ? "dark" : "ghost"} size="sm" aria-current={step === i ? "step" : undefined} disabled={busy || applying || !ready || (i > 0 && validation.errors.length > 0) || (i === 2 && !result && !lastFit)} onClick={() => setStep(i as 0 | 1 | 2)}>{i + 1}. {label}</Button>)}</nav>
      <div className="estimation-body" aria-busy={!ready || busy || applying} inert={!ready}>
        {storageError ? <div className="estimation-error" role="alert"><p>{storageError}</p><p>Unsaved changes are kept on this device. Export setup JSON to keep a separate copy.</p>{storageError.includes("ESTIMATION_REVISION_CONFLICT") ? <Button size="sm" variant="secondary" onClick={async () => { await reloadStorage(); setStep(0); }}>Load shared setup</Button> : <Button size="sm" variant="secondary" onClick={retryStorage}>Retry cloud save</Button>}</div> : null}
        {error ? <p role="alert" className="estimation-error">{error}</p> : null}
        <p className="estimation-hint">Time window: {snapshot.settings.initialTime}–{snapshot.settings.finalTime} {snapshot.settings.timeUnit} · Step {snapshot.settings.timeStep}</p>
        {stale ? <p className="estimation-error" role="status">{result?.algorithmVersion !== ESTIMATION_ALGORITHM_VERSION ? "These results used an older estimation algorithm. Run estimation again before applying them." : "The model, observations or settings changed. Run again before applying these results."}</p> : null}
        <p className="estimation-hint">Observed data, parameter settings and results are shared with everyone who can edit this project.</p>
        {step === 0 ? <div className="estimation-data-layout">
          <aside className="estimation-series"><h3>Observed series</h3><p className="estimation-hint">Select one series, then Continue to fit against it. Other series stay saved.</p>
            {doc.series.map(s => <Button key={s.id} size="sm" variant={s.id === active?.id ? "dark" : "ghost"} aria-pressed={s.id === active?.id} onClick={() => selectSeries(s.id)} disabled={busy}>{targets.find(t => t.id === s.targetId)?.label ?? "Missing target"}<small>{s.measurement}</small></Button>)}
            <Label htmlFor="estimation-target">Model element</Label><select id="estimation-target" value={chosen} onChange={e => setChosen(e.target.value)} disabled={busy} className="simulation-select"><option value="">Choose a target</option>{(["stock", "variable", "flow"] as const).map(kind => <optgroup key={kind} label={kind === "stock" ? "Stocks" : kind === "flow" ? "Flows" : "Variables"}>{targets.filter(t => t.kind === kind).map(t => <option key={t.id} value={t.id}>{t.label}{t.units ? ` · ${t.units}` : ""}</option>)}</optgroup>)}</select>
            <Button size="sm" variant="secondary" disabled={busy || !targets.length || doc.series.length >= 100} onClick={addSeries}><Plus size={14} />Add series</Button>
          </aside>
          <section className="estimation-series-body">
            {!active ? <div className="estimation-empty"><h3>Add observed data</h3><p>Choose a stock, variable or flow. Enter measured values against time, paste a table, or import setup JSON.</p></div> : <>
              <div className="estimation-series-heading"><h3>{target?.label ?? "Missing target"} <small>{target?.kind}</small></h3><Button size="sm" variant="ghost" aria-label="Remove observed series" disabled={busy} onClick={() => { setDoc(d => { const series = d.series.filter(s => s.id !== active.id); return { ...d, series, options: { ...d.options, selectedSeriesId: series[0]?.id } }; }); setError(""); }}><Trash2 size={14} />Remove</Button></div>
              {!target ? <><Label htmlFor="estimation-repair-target">Replace missing target</Label><select id="estimation-repair-target" className="simulation-select" value="" disabled={busy} onChange={e => { const next = targets.find(t => t.id === e.target.value); if (next) updateSeries({ targetId: next.id, units: next.units ?? "", measurement: next.kind === "flow" ? "rate" : "point" }); }}><option value="">Choose a model element</option>{targets.map(t => <option key={t.id} value={t.id}>{t.label} · {t.kind}</option>)}</select></> : null}
              <p className="estimation-hint">{interval ? "Enter the start and end of each measured period." : "Enter the time each measurement was taken. Times can be irregular and need not match the model time step."} Values use {active.units || "the model’s unspecified units"}. Blank values are skipped. Model curves use the model time step.</p>
              <div className="estimation-table-wrap" onPaste={e => { const text = e.clipboardData.getData("text"); if (text.includes("\t") || text.includes("\n")) { e.preventDefault(); loadTable(text, false); } }}>
                <table className="estimation-table"><caption className="sr-only">Observed values for {target?.label}</caption><thead><tr><th>{interval ? "Start" : "Time"} ({snapshot.settings.timeUnit})</th>{interval ? <th>End ({snapshot.settings.timeUnit})</th> : null}<th>Observed ({active.units || "value"})</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{active.rows.map((row, i) => <tr key={i}>{(["time", ...(interval ? ["end"] : []), "value"] as Array<"time" | "end" | "value">).map(field => {
                  const issue = validation.errors.find(e => e.seriesId === active.id && e.row === i && e.field === field);
                  return <td key={field}><Input aria-label={`${field === "value" ? "Observed value" : field === "end" ? "End time" : "Time"} row ${i + 1}`} inputMode="decimal" value={row[field]} disabled={busy} aria-invalid={!!issue} aria-describedby={issue ? `observation-${active.id}-${i}-${field}` : undefined} onChange={e => updateSeries({ rows: active.rows.map((r, index) => index === i ? { ...r, [field]: e.target.value } : r) })} />{issue ? <small id={`observation-${active.id}-${i}-${field}`} className="estimation-field-error">{issue.message}</small> : null}</td>;
                })}<td><Button size="sm" variant="ghost" disabled={busy} aria-label={`Delete row ${i + 1}`} onClick={() => updateSeries({ rows: active.rows.filter((_, index) => index !== i) })}><Trash2 size={14} /></Button></td></tr>)}</tbody></table>
              </div>
              <Button size="sm" variant="ghost" disabled={busy || active.rows.length >= 10000} onClick={() => updateSeries({ rows: [...active.rows, emptyRow()] })}><Plus size={14} />Add row</Button>
              <p className="estimation-hint">Paste a table into a cell to map its columns. Observations are comparison data; they do not replace model equations.</p>
              <p className="estimation-hint">Enter values at two or more distinct times. A straight least-squares line through these observations becomes the fitting target, only between the first and last observation.</p>
              {validation.errors.filter(e => e.seriesId === active.id && e.row === undefined).map((e, i) => <p key={i} className="estimation-field-error">{e.message}</p>)}
            </>}
          </section>
        </div> : null}
        {step === 1 ? <section><h3>Parameters to estimate</h3><p className="estimation-hint">Fitting to: <strong>{target?.label ?? "Missing target"}</strong> only.</p><p className="estimation-hint">Select numeric constants. Other parameters stay fixed. Bounds must include the starting value. Name constants embedded inside equations before estimating them.</p>
          <p className="estimation-hint">Powell adjusts the selected constants to minimise the squared gap between your model and the observed regression line. A straight trend can smooth away peaks or curved growth.</p>
          <div className="estimation-table-wrap"><table className="estimation-table"><caption className="sr-only">Parameter selection and bounds</caption><thead><tr><th>Estimate</th><th>Parameter / current value</th><th>Start</th><th>Minimum</th><th>Maximum</th></tr></thead><tbody>{candidates.map(p => { const selected = parameters.find(s => s.id === p.id); return <tr key={p.id}><td><input type="checkbox" aria-label={`Estimate ${p.label}`} checked={!!selected} onChange={() => toggleParameter(p.id)} disabled={busy} /></td><td>{p.label}<small>{fmt(p.value)} {p.units}</small></td>{(["start", "min", "max"] as const).map(field => <td key={field}><Input aria-label={`${p.label} ${field}`} inputMode="decimal" disabled={!selected || busy} value={selected?.[field] ?? ""} onChange={e => patchParameter(p.id, { [field]: e.target.value })} /></td>)}</tr>; })}</tbody></table></div>
          {!candidates.length ? <p className="estimation-error">Add a variable with a numeric constant equation to make a parameter available.</p> : null}
          {parameters.filter(p => !candidates.some(c => c.id === p.id)).map(p => <p key={p.id} className="estimation-error">Selected parameter {p.id} is no longer a constant. <Button size="sm" variant="ghost" onClick={() => updateSeries({ parameters: parameters.filter(parameter => parameter.id !== p.id) })}>Remove selection</Button></p>)}
          <p className="estimation-hint">A good fit does not prove a unique solution. Parameters that appear only as a product can compensate for each other; fix one or add independent observations.</p>
          <SimulationSection title="Fitting settings"><div className="estimation-settings">{([ ["maxEvaluations", "Maximum evaluations"], ["parameterTolerance", "Parameter tolerance"], ["errorTolerance", "Error tolerance"] ] as const).map(([field, label]) => <label key={field}>{label}<Input inputMode="decimal" value={doc.options[field]} disabled={busy} onChange={e => setDoc(d => ({ ...d, options: { ...d.options, [field]: e.target.value } }))} /></label>)}</div></SimulationSection>
        </section> : null}
        {step === 2 && !result && lastFit ? <section><h3>Saved estimated parameters</h3><p className="estimation-hint">{statusCopy[lastFit.status]} · {lastFit.fitTarget === REGRESSION_FIT_TARGET ? "Fitted to observed regression line" : "Legacy fit to original observations"} · Model revision {lastFit.modelRevision} · {lastFit.occurredAt}. Run estimation again to refresh charts and apply these parameters.</p><div className="estimation-table-wrap"><table className="estimation-table"><caption>Saved estimated parameters</caption><thead><tr><th>Parameter</th><th>Start</th><th>Estimated</th><th>Bounds</th></tr></thead><tbody>{lastFit.parameters.map(parameter => <tr key={parameter.id}><td>{parameter.label}</td><td>{fmt(parameter.start)}</td><td>{fmt(parameter.estimated)}</td><td>{fmt(parameter.min)}–{fmt(parameter.max)}</td></tr>)}</tbody></table></div></section> : null}
        {step === 2 && result ? <section>
          <div className="estimation-result-summary"><strong>{statusCopy[result.status]}</strong><span>Baseline error: {fmt(result.baselineError)}</span>{result.fittedError === undefined ? null : <span>Fitted error: {fmt(result.fittedError)}{result.baselineError > 0 ? ` · ${fmt((1 - result.fittedError / result.baselineError) * 100)}% improvement` : ""}</span>}<span>{result.evaluations} candidate evaluations · {(result.elapsedMs / 1000).toFixed(1)}s · {result.invalidEvaluations} invalid candidates</span></div>
          {result.status === "limit" ? <p className="estimation-hint">Showing the best candidate found before the limit. Convergence was not established.</p> : null}
          {result.parameters.length ? <div className="estimation-table-wrap"><table className="estimation-table"><caption>Estimated parameters</caption><thead><tr><th>Parameter</th><th>Original</th><th>Start</th><th>Estimated</th><th>Bounds</th></tr></thead><tbody>{result.parameters.map(p => <tr key={p.id}><td>{p.label}</td><td>{fmt(p.original)}</td><td>{fmt(p.start)}</td><td>{fmt(p.estimated)}{Math.min(p.estimated - p.min, p.max - p.estimated) <= (p.max - p.min) * 0.001 ? <small>Near bound</small> : null}</td><td>{fmt(p.min)}–{fmt(p.max)}</td></tr>)}</tbody></table></div> : null}
          {result.comparisons.map(c => <section key={c.id} className="estimation-comparison">
            <EstimationChart comparison={c} timeUnit={result.snapshot.settings.timeUnit} />
            <div className="estimation-actions"><Button size="sm" variant="secondary" disabled={busy || applying} onClick={() => {
              try {
                download("estimation-result.svg", createEstimationGraphSvg(c, { timeUnit: result.snapshot.settings.timeUnit, modelRevision: result.snapshot.revision, occurredAt: result.occurredAt }), "image/svg+xml");
              } catch (error) { setError(error instanceof Error ? error.message : "Could not save the graph."); }
            }}>Save graph (SVG)</Button></div>
            {c.trend ? <p className="estimation-hint">Observed trend: y = {fmt(c.trend.slope)} × time {c.trend.intercept < 0 ? "−" : "+"} {fmt(Math.abs(c.trend.intercept))}. Regression RMSE against original observations: {fmt(c.trend.observationRmse)} {c.units}.</p> : <p className="estimation-hint">Legacy result fitted directly to the original observations. Run again to fit the regression line.</p>}
            <p className="estimation-hint">RMSE against {c.trend ? "observed trend" : "original observations"}: initial {fmt(c.baselineRmse)}{c.fittedRmse === undefined ? "" : ` · estimated ${fmt(c.fittedRmse)}`} {c.units}</p>
            <SimulationSection title={`Prediction table · ${c.target.label}`}><div className="estimation-table-wrap"><table className="estimation-table"><thead><tr><th>Time</th><th>Observed value</th>{c.trend ? <th>Observed trend</th> : null}<th>Model (initial)</th><th>Model (estimated)</th><th>{c.trend ? "Residual to trend" : "Residual to observation"}</th></tr></thead><tbody>{c.observations.map((o, i) => <tr key={i}><td>{fmt(o.time)}{o.end === undefined ? "" : `–${fmt(o.end)}`}</td><td>{fmt(o.value)}</td>{c.trend ? <td>{fmt(o.trend!)}</td> : null}<td>{fmt(o.baseline)}</td><td>{o.fitted === undefined ? "—" : fmt(o.fitted)}</td><td>{o.fitted === undefined ? "—" : fmt(o.fitted - (o.trend ?? o.value))}</td></tr>)}</tbody></table></div></SimulationSection>
          </section>)}
          <div className="estimation-actions"><Button size="sm" disabled={busy || applying || stale || !!storageError || !canEdit || !result.parameters.length || result.status === "insensitive"} onClick={() => void apply()}>{applying ? "Applying to model…" : "Apply estimated constants to model"}</Button></div>
          {!canEdit ? <p className="estimation-hint">You can inspect fits. Editing this project requires permission.</p> : null}
        </section> : null}
        {busy ? <div className="estimation-progress" role="status"><span>Running {progress ? "Powell estimation" : "simulation"}… · {elapsed.toFixed(0)}s</span>{progress ? <span>{progress.evaluations} / {doc.options.maxEvaluations} evaluations · Best error {Number.isFinite(progress.error) ? fmt(progress.error) : "No valid candidate yet"}</span> : null}<Button size="sm" variant="secondary" onClick={cancel}>Cancel estimation</Button></div> : null}
        {notice ? <p role="status" className="estimation-hint">{notice}</p> : null}
      </div>
      <footer className="estimation-footer"><div><small role="status">{storage}</small><div className="estimation-actions"><Button size="sm" variant="ghost" disabled={!ready || busy} onClick={() => download("estimation-setup.json", serializeEstimationSetup(doc))}>Export setup JSON</Button><Button size="sm" variant="ghost" disabled={!ready || busy} onClick={() => jsonRef.current?.click()}>Import setup JSON</Button></div></div><div className="estimation-actions">{step === 0 ? <Button size="sm" disabled={!ready || busy || !doc.series.length} onClick={() => { if (validation.errors.length) setError(validation.errors[0].message); else { setStep(1); setError(""); } }}>Continue</Button> : <Button size="sm" disabled={!ready || busy || applying} onClick={() => void run()}>{result?.parameters.length ? "Run again" : "Run estimation"}</Button>}</div></footer>
      <input hidden ref={jsonRef} type="file" accept="application/json,.json" aria-label="Import estimation setup" onChange={async e => { const file = e.target.files?.[0]; e.target.value = ""; if (!file) return; try { if (file.size > 20_000_000) throw new Error("Use an estimation file smaller than 20 MB."); const imported = parseEstimationDocument(JSON.parse(await file.text())); setDoc(current => appendEstimationSetup(current, imported, uid)); setChosen(""); setStep(0); setError(""); setNotice("Setup imported. Observation series added; existing data kept. Run estimation again before applying."); } catch (e) { setError((e as Error).message); } }} />
      <Dialog open={!!table} onOpenChange={open => { if (!open) setTable(null); }}><DialogContent className="estimation-import-dialog"><DialogTitle>Map observation columns</DialogTitle><DialogDescription>Preview the data, choose columns, then import into this series.</DialogDescription>{table ? <><label className="estimation-check"><input type="checkbox" checked={header} onChange={e => setHeader(e.target.checked)} />First row contains headings</label>{(["time", ...(interval ? ["end"] : []), "value"] as Array<keyof typeof mapping>).map(field => <label key={field}>{field === "time" ? "Time / start column" : field === "end" ? "End column" : "Observed value column"}<select className="simulation-select" aria-label={`Import ${field} column`} value={mapping[field]} onChange={e => setMapping(m => ({ ...m, [field]: Number(e.target.value) }))}>{Array.from({ length: Math.max(...table.slice(0, 5).map(r => r.length)) }, (_, i) => <option key={i} value={i}>{header ? table[0][i] || `Column ${i + 1}` : `Column ${i + 1}`}</option>)}</select></label>)}<div className="estimation-table-wrap"><table className="estimation-table"><tbody>{table.slice(0, 5).map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell || "—"}</td>)}</tr>)}</tbody></table></div>{error ? <p role="alert" className="estimation-error">{error}</p> : null}<Button onClick={importRows}>Import rows</Button></> : null}</DialogContent></Dialog>
    </DialogContent>
  </Dialog>;
}
