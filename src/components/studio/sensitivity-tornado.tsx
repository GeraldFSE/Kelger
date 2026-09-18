"use client";

import { SENSITIVITY_DISPLAYS, sortSensitivityRows, type SensitivityDisplay, type SensitivityResult } from "@/lib/sensitivity";

/**
 * Vensim's Tornado graph: one row per constant, a bar for the −10 % run and
 * one for the +10 % run, scaled to the largest bar. Signed displays
 * (variance, payoff) grow from a centre axis; unsigned ones grow from the
 * left. Every bar carries its value and its run label, so colour is never
 * the only cue.
 */

const number = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 6 });

function formatMetric(value: number, percent: boolean) {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) >= 1e6) return `${value.toExponential(5)}${percent ? " %" : ""}`;
  return `${number.format(value)}${percent ? " %" : ""}`;
}

/** Where the value sits: just past the bar's end, or inside its end when the bar is long. */
function labelStyle(width: number, negative: boolean, inside: boolean, signed: boolean) {
  // `end` is the bar's far edge as a percentage of the track; inside labels sit 4px before it, outside labels 4px after.
  if (!signed) return inside ? { right: `calc(${100 - width}% + 4px)` } : { left: `calc(${width}% + 4px)` };
  if (negative) return inside ? { left: `calc(${50 - width}% + 4px)` } : { right: `calc(${50 + width}% + 4px)` };
  return inside ? { right: `calc(${50 - width}% + 4px)` } : { left: `calc(${50 + width}% + 4px)` };
}

export function SensitivityTornado({ result, display, hideZeros }: { result: SensitivityResult; display: SensitivityDisplay; hideZeros: boolean }) {
  const meta = SENSITIVITY_DISPLAYS.find((entry) => entry.id === display)!;
  const rows = sortSensitivityRows(result.rows, display, hideZeros);
  const largest = Math.max(1e-12, ...rows.flatMap((row) => [Math.abs(row.minus.metrics[display]) || 0, Math.abs(row.plus.metrics[display]) || 0]));
  const percent = (value: number) => (Number.isFinite(value) ? (Math.abs(value) / largest) * (meta.signed ? 50 : 100) : 0);
  const unit = result.target.units ? ` (${result.target.units})` : "";

  if (!rows.length) return <p className="sensitivity-empty" role="status">Every constant leaves {result.target.label} unchanged under ±{Math.round(result.perturbation * 100)} %, so there is nothing to rank.</p>;

  return (
    <div className="sensitivity-tornado">
      <dl className="sensitivity-meta">
        <div><dt>Variable</dt><dd>{result.target.label}{unit}</dd></div>
        <div><dt>Display</dt><dd>{meta.label}</dd></div>
        <div><dt>Runs</dt><dd>base + {rows.length * 2} ({result.rows.length} constants × ±{Math.round(result.perturbation * 100)} %)</dd></div>
      </dl>
      <table className="sensitivity-table">
        <caption className="sr-only">Sensitivity of {result.target.label} to each constant: {meta.label}</caption>
        <thead className="sr-only"><tr><th scope="col">Constant</th><th scope="col">Run</th><th scope="col">Value</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            ["minus", "plus"] as const).map((side, index) => {
              const run = row[side];
              const value = run.metrics[display];
              const width = percent(value);
              const negative = meta.signed && value < 0;
              // A long bar carries its value inside, as Vensim does, so the label never leaves the track.
              const inside = width > (meta.signed ? 34 : 68);
              return (
                <tr key={`${row.id}-${side}`} className={`sensitivity-row sensitivity-row--${side}${index === 0 ? " sensitivity-row--first" : ""}`}>
                  {index === 0 ? <th scope="rowgroup" rowSpan={2} className="sensitivity-constant"><span>{row.label} = {number.format(row.value)}</span>{row.units ? <small>{row.units}</small> : null}</th> : null}
                  <td className="sensitivity-run">{side === "minus" ? "−" : "+"}({number.format(run.value)})</td>
                  <td className="sensitivity-bar-cell">
                    <div className={`sensitivity-track${meta.signed ? " sensitivity-track--signed" : ""}`}>
                      {run.error ? <span className="sensitivity-error">Run failed: {run.error}</span> : (
                        <>
                          <div className={`sensitivity-bar sensitivity-bar--${side}${negative ? " sensitivity-bar--negative" : ""}`} style={meta.signed ? (negative ? { right: "50%", width: `${width}%` } : { left: "50%", width: `${width}%` }) : { left: 0, width: `${width}%` }} aria-hidden="true" />
                          <span className={`sensitivity-value${inside ? " sensitivity-value--inside" : ""}`} style={labelStyle(width, negative, inside, meta.signed)}>{formatMetric(value, meta.percent)}</span>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            }),
          )}
        </tbody>
      </table>
      <p className="sensitivity-legend" aria-hidden="true"><span className="sensitivity-swatch sensitivity-swatch--minus" /> −10 % run <span className="sensitivity-swatch sensitivity-swatch--plus" /> +10 % run · rows ordered by impact</p>
    </div>
  );
}
