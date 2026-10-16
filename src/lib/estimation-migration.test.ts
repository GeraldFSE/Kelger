import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runEstimation, type EstimationInput } from "./estimation";
import { emptyEstimation } from "./estimation-storage";
import { estimationCloudDocument } from "./estimation-shared-document";

const sql = (name: string) => readFileSync(fileURLToPath(new URL(`../../migrations/${name}`, import.meta.url)), "utf8");
const owner = "00000000-0000-0000-0000-000000000001";
let db: PGlite;
const operation = (values: Record<string, unknown> = { rate: 4, duration: 0.5 }) => ({ id: "fit-1", sessionId: "p1", schemaVersion: 1, kind: "estimate_parameters", baseRevision: 7, expectedModelSettings: {}, parameterValues: values });
const apply = (op = operation()) => db.query<{ revision: number }>("select studio_apply_parameter_estimates('p1',$1::jsonb) as revision", [JSON.stringify(op)]);
const draft = () => ({ format: "kelger-estimation", version: 1, series: [{ id: "observed", targetId: "rate", measurement: "point", units: "", weight: "1", scale: "", rows: [{ time: "1.125", end: "", value: "4.5" }, { time: "2", end: "", value: "" }] }], parameters: [{ id: "rate", start: "2", min: "0", max: "10" }], options: { maxEvaluations: "1500", parameterTolerance: "0.000001", errorTolerance: "0.00000001" }, lastFit: { parameters: [{ id: "rate", label: "Rate", start: 2, min: 0, max: 10, original: 2, estimated: 4 }], status: "converged", modelRevision: 7, occurredAt: "2026-10-16T13:00:00Z" } });
const saveDraft = (document: unknown = draft(), revision = 0, id = "00000000-0000-0000-0000-000000000010") => db.query<{ revision: number }>("select studio_save_estimation_workspace('p1',$1,$2::uuid,$3::jsonb) as revision", [revision, id, JSON.stringify(document)]);

describe("parameter application migration on Postgres", () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key, email text, email_verified boolean);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user_id',true),'')::uuid $$;
      create schema realtime;
      create table realtime.channels(pattern text, description text, enabled boolean);
      create table realtime.messages(channel_name text);
      create function realtime.channel_name() returns text language sql as $$select ''::text$$;
      create function realtime.publish(text,text,jsonb) returns void language sql as $$select$$;
    `);
    // Exercise the real existing schema, authorisation functions and triggers, not replacement tables.
    await db.exec(sql("20260914171358_nodal-backend.sql"));
    await db.exec(sql("20260914173006_harden-model-records.sql"));
    await db.exec(sql("20260916090000_model-settings.sql"));
    await db.exec(sql("20260918090000_fix-model-patch-operators.sql"));
    await db.exec(sql("20261016130000_parameter-estimation.sql"));
    await db.exec(sql("20261016131432_estimation-workspaces.sql"));
    await db.exec(sql("20261016133229_estimation-conflict-response.sql"));
    await db.exec(sql("20261016142426_series-estimation-workspaces.sql"));
    await db.exec(sql("20261016143054_retain-unassigned-estimation-drafts.sql"));
    await db.exec(sql("20261016150255_shared-estimation-sync.sql"));
    await db.exec("grant usage on schema auth to authenticated,anon");
    await db.query("insert into auth.users values ($1,'owner@example.test',true)", [owner]);
  }, 30000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec("delete from studio_projects");
    await db.query("select set_config('test.user_id',$1,false)", [owner]);
    await db.query("insert into studio_projects(id,owner_id,title,revision) values ('p1',$1,'Model',7)", [owner]);
    for (const [id, equation] of [["rate", "2"], ["duration", "0.3"]]) {
      await db.query("insert into studio_nodes values ('p1',$1,$2::jsonb)", [id, JSON.stringify({ id, kind: "variable", label: id, x: 0, y: 0, equation })]);
    }
  });
  it("updates multiple parameters once, preserving fields and idempotency", async () => {
    expect((await apply()).rows[0].revision).toBe(8);
    expect((await apply()).rows[0].revision).toBe(8);
    const nodes = await db.query<{ id: string; data: { equation: string; label: string; x: number } }>("select id,data from studio_nodes order by id");
    expect(nodes.rows.map(n => n.data.equation)).toEqual(["0.5", "4"]);
    expect(nodes.rows[1].data).toMatchObject({ label: "rate", x: 0 });
    expect((await db.query("select * from studio_model_operations")).rows).toHaveLength(1);
    expect((await db.query("select * from studio_research_events")).rows).toHaveLength(0);
  });
  it("rolls back every parameter when any entry is invalid", async () => {
    await expect(apply(operation({ duration: 1, rate: "bad" }))).rejects.toThrow(/Invalid parameter/);
    const nodes = await db.query<{ data: { equation: string } }>("select data from studio_nodes order by id");
    expect(nodes.rows.map(n => n.data.equation)).toEqual(["0.3", "2"]);
    expect((await db.query("select * from studio_model_operations")).rows).toHaveLength(0);
  });
  it("rejects stale revisions, missing targets, derived variables, oversized and malformed payloads", async () => {
    await expect(apply({ ...operation(), baseRevision: 6 })).rejects.toThrow(/REVISION_CONFLICT/);
    await expect(apply(operation({ missing: 1 }))).rejects.toThrow(/Invalid parameter/);
    await db.exec(`update studio_nodes set data=data || '{"equation":"rate * 2"}' where id='duration'`);
    await expect(apply()).rejects.toThrow(/Invalid parameter/);
    await expect(apply(operation({}))).rejects.toThrow(/count/);
    await expect(apply(operation(Object.fromEntries(Array.from({ length: 31 }, (_, i) => [String(i), i]))))).rejects.toThrow(/count/);
    await expect(apply(operation({ rate: null }))).rejects.toThrow(/Invalid parameter/);
  });
  it("enforces project edit permission and consent-gates the normal model-change event", async () => {
    await db.query("select set_config('test.user_id',$1,false)", ["00000000-0000-0000-0000-000000000002"]);
    await expect(apply()).rejects.toThrow(/Forbidden/);
    await db.query("select set_config('test.user_id',$1,false)", [owner]);
    await db.exec("update studio_projects set research_consent=true");
    await apply();
    expect((await db.query("select event_type from studio_research_events")).rows).toEqual([{ event_type: "model_change" }]);
  });
  it("rejects changed time settings even when the graph revision is unchanged", async () => {
    await db.exec(`update studio_projects set model_settings='{"timeUnit":"year","initialTime":0,"finalTime":10,"timeStep":1}'`);
    await expect(apply()).rejects.toThrow(/time settings changed/);
    expect((await db.query("select revision from studio_projects")).rows).toEqual([{ revision: 7 }]);
  });
  it("persists and reloads observation drafts, parameter bounds and fitted values independently of the model", async () => {
    const document = { ...draft(), options: { ...draft().options, selectedSeriesId: "observed", fitTarget: "linear-trend-v1" }, lastFit: { ...draft().lastFit, fitTarget: "linear-trend-v1" } };
    expect((await saveDraft(document)).rows[0].revision).toBe(1);
    expect((await saveDraft(document)).rows[0].revision).toBe(1);
    const loaded = await db.query<{ saved: { revision: number; document: unknown } }>("select studio_load_estimation_workspace('p1') as saved");
    expect(loaded.rows[0].saved).toEqual({ revision: 1, document });
    expect((await db.query("select * from studio_estimation_observations")).rows).toHaveLength(2);
    expect((await db.query("select revision from studio_projects")).rows).toEqual([{ revision: 7 }]);
    expect((await db.query("select * from studio_research_events")).rows).toHaveLength(0);
    await expect(saveDraft(draft(), 0, "00000000-0000-0000-0000-000000000011")).rejects.toThrow(/ESTIMATION_REVISION_CONFLICT/);
  });
  it("keeps estimation writes atomic when rows are malformed or exceed the combined limit", async () => {
    await saveDraft();
    const malformed = draft(); malformed.series.push({ ...malformed.series[0] });
    await expect(saveDraft(malformed, 1, "00000000-0000-0000-0000-000000000011")).rejects.toThrow();
    const oversized = draft(); oversized.series[0].rows = Array.from({ length: 10001 }, () => ({ time: "1", end: "", value: "4" }));
    await expect(saveDraft(oversized, 1, "00000000-0000-0000-0000-000000000011")).rejects.toThrow(/Observation limit/);
    expect((await db.query("select revision from studio_estimation_workspaces")).rows).toEqual([{ revision: 1 }]);
    expect((await db.query("select * from studio_estimation_series")).rows).toHaveLength(1);
  });
  it("persists independent per-series bounds and fits, rejects cross-series fits, and blocks old-tab overwrites", async () => {
    const legacy = draft();
    const document = { format: legacy.format, version: 2, options: legacy.options, legacyLastFit: null, legacyParameters: [], series: [
      { ...legacy.series[0], parameters: legacy.parameters, lastFit: { ...legacy.lastFit, seriesId: "observed" } },
      { ...legacy.series[0], id: "other", parameters: [{ ...legacy.parameters[0], max: "20" }], lastFit: { ...legacy.lastFit, seriesId: "other", parameters: [{ ...legacy.lastFit.parameters[0], estimated: 9 }] } },
      { ...legacy.series[0], id: "new", parameters: [], lastFit: null },
    ] };
    const save = (payload: unknown = document, revision = 0, id = "00000000-0000-0000-0000-000000000030") => db.query<{ revision: number }>("select studio_save_estimation_workspace_v2('p1',$1,$2::uuid,$3::jsonb) as revision", [revision, id, JSON.stringify(payload)]);
    expect((await save()).rows[0].revision).toBe(1);
    expect((await save()).rows[0].revision).toBe(1);
    expect((await db.query<{ saved: unknown }>("select studio_load_estimation_workspace_v2('p1') as saved")).rows[0].saved).toEqual({ revision: 1, document });
    expect((await db.query("select series_id,max_value from studio_estimation_series_parameters order by series_id")).rows).toEqual([{ series_id: "observed", max_value: "10" }, { series_id: "other", max_value: "20" }]);
    await expect(save(document, 0, "00000000-0000-0000-0000-000000000031")).rejects.toThrow(/ESTIMATION_REVISION_CONFLICT/);
    const crossed = structuredClone(document); crossed.series[0].lastFit!.seriesId = "other";
    await expect(save(crossed, 1, "00000000-0000-0000-0000-000000000032")).rejects.toThrow(/another series/);
    await expect(saveDraft(draft(), 1)).rejects.toThrow(/Reload this page/);
    await db.exec("set role authenticated");
    try {
      expect((await db.query("select * from studio_estimation_series_parameters")).rows).toHaveLength(2);
      await expect(db.exec("delete from studio_estimation_series_parameters")).rejects.toThrow(/permission denied/);
      await db.query("select set_config('test.user_id',$1,false)", ["00000000-0000-0000-0000-000000000002"]);
      expect((await db.query("select * from studio_estimation_series_parameters")).rows).toHaveLength(0);
    } finally { await db.exec("reset role"); }
    await db.exec("set role anon");
    try { await expect(db.query("select studio_load_estimation_workspace_v2('p1')")).rejects.toThrow(/permission denied/); }
    finally { await db.exec("reset role"); }
    await db.exec("delete from studio_projects");
    expect((await db.query("select * from studio_estimation_series_parameters")).rows).toHaveLength(0);
  });
  it("shares the owner workspace on shared projects, retains private recovery rows and denies direct writes", async () => {
    const other = "00000000-0000-0000-0000-000000000002";
    await db.query("insert into auth.users values ($1,'other@example.test',true) on conflict do nothing", [other]);
    await db.exec("update studio_projects set privacy='shared'");
    await saveDraft();
    await db.exec("set role authenticated");
    try {
      expect((await db.query("select * from studio_estimation_workspaces")).rows).toHaveLength(1);
      await db.query("select set_config('test.user_id',$1,false)", [other]);
      expect((await db.query("select * from studio_estimation_workspaces")).rows).toHaveLength(1);
      expect((await db.query<{ saved: unknown }>("select studio_load_estimation_workspace('p1') as saved")).rows[0].saved).toBeNull();
      expect((await saveDraft()).rows[0].revision).toBe(1);
      await expect(db.exec("delete from studio_estimation_workspaces")).rejects.toThrow(/permission denied/);
    } finally { await db.exec("reset role"); }
    expect((await db.query("select * from studio_estimation_workspaces")).rows).toHaveLength(2);
    await db.exec("set role anon");
    try {
      await expect(db.query("select studio_load_estimation_workspace('p1')")).rejects.toThrow(/permission denied/);
      await expect(saveDraft()).rejects.toThrow(/permission denied/);
    } finally { await db.exec("reset role"); }
    await db.exec("update studio_projects set privacy='private'");
    await expect(saveDraft(draft(), 1)).rejects.toThrow(/Project unavailable/);
    await db.exec("delete from studio_projects");
    expect((await db.query("select * from studio_estimation_observations")).rows).toHaveLength(0);
  });
  it("shares full reports and edits between users, chunks curves, and guards application with the shared revision", async () => {
    const other = "00000000-0000-0000-0000-000000000003";
    await db.query("insert into auth.users values ($1,'editor@example.test',true) on conflict do nothing", [other]);
    await db.exec("update studio_projects set privacy='shared'");
    const input: EstimationInput = { snapshot: { revision: 7, nodes: [
      { id: "stock", label: "Stock", kind: "stock", initialValue: 0, x: 0, y: 0, detail: "" },
      { id: "rate", label: "Rate", kind: "variable", equation: "2", x: 0, y: 0, detail: "" },
    ], edges: [], settings: { initialTime: 0, finalTime: 2, timeStep: 0.01, savePer: 0.01, timeUnit: "month" } }, setup: {
      fitTarget: "linear-trend-v1", series: [{ id: "s", targetId: "rate", units: "", measurement: "point", weight: "1", scale: "", rows: [{ time: "0", end: "", value: "4" }, { time: "2", end: "", value: "4" }] }],
      parameters: [{ id: "rate", start: 2, min: 0, max: 10 }], options: {},
    } };
    const result = runEstimation(input);
    const document = estimationCloudDocument({ ...emptyEstimation(), series: input.setup.series.map(series => ({ ...series, parameters: [{ id: "rate", start: "2", min: "0", max: "10" }], result })) });
    const save = (payload = document, revision = 0, id = crypto.randomUUID()) => db.query<{ revision: number }>("select studio_save_estimation_workspace_v3('p1',$1,$2::uuid,$3::jsonb) as revision", [revision, id, JSON.stringify(payload)]);
    const load = () => db.query<{ saved: { revision: number; document: typeof document } }>("select studio_load_estimation_workspace_v3('p1') as saved");
    const saveId = crypto.randomUUID();
    expect((await save(document, 0, saveId)).rows[0].revision).toBe(1);
    expect((await save(document, 0, saveId)).rows[0].revision).toBe(1);
    expect((await load()).rows[0].saved.document).toEqual(document);
    expect((await db.query("select * from studio_estimation_result_chunks where section='times'")).rows).toHaveLength(2);
    await db.exec("set role authenticated");
    try {
      await db.query("select set_config('test.user_id',$1,false)", [other]);
      expect((await load()).rows[0].saved.document).toEqual(document);
      expect((await db.query("select * from studio_estimation_result_chunks")).rows.length).toBeGreaterThan(0);
      const next = structuredClone(document); next.series[0].parameters[0].max = "20"; next.options.maxEvaluations = "500";
      expect((await save(next, 1)).rows[0].revision).toBe(2);
      await expect(save(document, 1)).rejects.toThrow(/ESTIMATION_REVISION_CONFLICT/);
      await expect(apply({ ...operation(), expectedEstimationRevision: 1 } as ReturnType<typeof operation>)).rejects.toThrow(/ESTIMATION_REVISION_CONFLICT/);
      const op = { ...operation(), expectedEstimationRevision: 2 };
      expect((await apply(op)).rows[0].revision).toBe(8);
      await save(next, 2);
      expect((await apply(op)).rows[0].revision).toBe(8);
      await expect(db.exec("delete from studio_estimation_result_chunks")).rejects.toThrow(/permission denied/);
      await db.query("select set_config('test.user_id',$1,false)", [owner]);
      expect((await load()).rows[0].saved.document.options.maxEvaluations).toBe("500");
      await expect(db.query("select studio_save_estimation_workspace_v2('p1',3,$1::uuid,$2::jsonb)", [crypto.randomUUID(), JSON.stringify(document)])).rejects.toThrow(/now shared/);
    } finally { await db.exec("reset role"); }
    expect((await db.query("select distinct account_id from studio_estimation_workspaces")).rows).toEqual([{ account_id: owner }]);
    const crossed = structuredClone(document); crossed.series[0].result!.comparisons[0].id = "other";
    await expect(save(crossed, 3)).rejects.toThrow(/Invalid result series/);
    await db.exec("delete from studio_projects");
    expect((await db.query("select * from studio_estimation_result_chunks")).rows).toHaveLength(0);
  });
});
