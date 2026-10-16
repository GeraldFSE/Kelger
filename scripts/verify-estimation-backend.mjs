import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@insforge/sdk";

// Read-only by default. --rehearse uses real sign-in on a disposable backend branch only.
process.loadEnvFile(process.env.INSFORGE_VERIFY_ENV_FILE ?? ".env.local");
assert(process.env.NEXT_PUBLIC_INSFORGE_URL, "Configure the InsForge URL first.");
assert(process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY, "Configure the anon key first.");
const linkedProject = JSON.parse(readFileSync(".insforge/project.json", "utf8"));
assert.equal(new URL(process.env.NEXT_PUBLIC_INSFORGE_URL).origin, new URL(linkedProject.oss_host).origin, "The app and CLI must point to the same backend.");
const client = createClient({ baseUrl: process.env.NEXT_PUBLIC_INSFORGE_URL, anonKey: process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY });
function query(sql) {
  return JSON.parse(execFileSync("npx", ["--yes", "@insforge/cli", "db", "query", sql, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
}
const config = await client.auth.getPublicAuthConfig();
assert(!config.error, "The public auth configuration must be reachable.");
console.log("PASS: SDK connection and public auth configuration");
const denied = await client.database.rpc("studio_apply_parameter_estimates", { project_id: "verification-no-project", operation: {} });
assert(denied.error && /permission denied|forbidden/i.test(denied.error.message), "Anonymous parameter application must be denied, not missing or reachable.");
console.log("PASS: anonymous callers cannot apply estimated parameters");
const { rows } = query(`select
  to_regprocedure('public.studio_apply_parameter_estimates(text,jsonb)') is not null as rpc_exists,
  not has_function_privilege('anon','public.studio_apply_parameter_estimates(text,jsonb)','execute') as anon_denied,
  has_function_privilege('authenticated','public.studio_apply_parameter_estimates(text,jsonb)','execute') as authenticated_allowed,
  (select relrowsecurity from pg_class where oid='public.studio_projects'::regclass) as project_rls,
  exists(select 1 from realtime.channels where pattern='kelger:admin' and enabled) as admin_channel,
  exists(select 1 from realtime.channels where pattern='studio:%' and enabled) as studio_channel,
  position('nodal:admin' in pg_get_functiondef('public.studio_notify_change()'::regprocedure))=0 as notifications_current,
  to_regclass('public.studio_public_profiles') is not null as creator_profiles,
  to_regprocedure('public.studio_save_estimation_workspace(text,integer,uuid,jsonb)') is not null as workspace_save_exists,
  not has_function_privilege('anon','public.studio_load_estimation_workspace(text)','execute') as workspace_anon_denied,
  not has_function_privilege('anon','public.studio_save_estimation_workspace(text,integer,uuid,jsonb)','execute') as workspace_save_anon_denied,
  has_function_privilege('authenticated','public.studio_save_estimation_workspace(text,integer,uuid,jsonb)','execute') as workspace_save_allowed,
  not has_function_privilege('authenticated','public._studio_save_estimation_workspace_v1(text,integer,uuid,jsonb)','execute') as workspace_internal_denied,
  not has_table_privilege('authenticated','public.studio_estimation_observations','update') as workspace_direct_writes_denied,
  to_regprocedure('public.studio_save_estimation_workspace_v2(text,integer,uuid,jsonb)') is not null as scoped_save_exists,
  not has_function_privilege('anon','public.studio_load_estimation_workspace_v2(text)','execute') as scoped_load_anon_denied,
  not has_function_privilege('anon','public.studio_save_estimation_workspace_v2(text,integer,uuid,jsonb)','execute') as scoped_save_anon_denied,
  has_function_privilege('authenticated','public.studio_save_estimation_workspace_v2(text,integer,uuid,jsonb)','execute') as scoped_save_allowed,
  not has_table_privilege('authenticated','public.studio_estimation_series_parameters','update') as scoped_direct_writes_denied,
  to_regprocedure('public.studio_save_estimation_workspace_v3(text,integer,uuid,jsonb)') is not null as shared_save_exists,
  not has_function_privilege('anon','public.studio_load_estimation_workspace_v3(text)','execute') as shared_load_anon_denied,
  not has_function_privilege('anon','public.studio_save_estimation_workspace_v3(text,integer,uuid,jsonb)','execute') as shared_save_anon_denied,
  has_function_privilege('authenticated','public.studio_save_estimation_workspace_v3(text,integer,uuid,jsonb)','execute') as shared_save_allowed,
  not has_function_privilege('authenticated','public._studio_apply_parameter_estimates_model(text,jsonb)','execute') as shared_apply_internal_denied,
  not has_function_privilege('authenticated','public._studio_save_personal_estimation_workspace_v2(text,integer,uuid,jsonb)','execute') as personal_save_internal_denied,
  not has_table_privilege('authenticated','public.studio_estimation_result_chunks','update') as result_direct_writes_denied,
  (select relrowsecurity from pg_class where oid='public.studio_estimation_result_chunks'::regclass) as result_rls,
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.studio_estimation_workspaces'::regclass,'public.studio_estimation_series'::regclass,'public.studio_estimation_observations'::regclass,'public.studio_estimation_parameters'::regclass,'public.studio_estimation_series_parameters'::regclass)) as workspace_rls`);
for (const [name, value] of Object.entries(rows[0])) assert.equal(value, true, `Backend check failed: ${name}`);
console.log("PASS: estimation RPC grants, project RLS, creator profiles and realtime configuration");

if (process.argv.includes("--rehearse")) {
  const linked = linkedProject;
  const parent = JSON.parse(readFileSync(".insforge/project.parent.json", "utf8"));
  assert.notEqual(linked.project_id, parent.project_id, "Write verification must run on a disposable backend branch, never the main project.");
  const projectId = `estimation-check-${randomUUID()}`;
  const email = `estimation-${randomUUID()}@example.invalid`, password = `${randomUUID()}aA1!`;
  const signedUp = await client.auth.signUp({ email, password, name: "Estimation verification" });
  assert(!signedUp.error && signedUp.data?.accessToken, "Disposable branch signup must succeed without email verification. No verification settings are changed by this script.");
  const signedIn = await client.auth.signInWithPassword({ email, password });
  assert(!signedIn.error && signedIn.data?.accessToken, "Real password sign-in must succeed.");
  console.log("PASS: real SDK signup and password sign-in on the disposable branch");
  const rpc = async (name, args) => {
    const response = await client.database.rpc(name, args);
    assert(!response.error, `${name}: ${response.error?.message}`);
    return response.data;
  };
  let created = false;
  try {
    await rpc("studio_identity", {});
    await rpc("studio_create_project", { project_id: projectId, project_title: "Estimation verification" }); created = true;
    const settings = { initialTime: 0, finalTime: 6, timeStep: 0.0625, timeUnit: "month" };
    await rpc("studio_configure_project", { project_id: projectId, settings: { model_settings: settings } });
    const nodes = [
      { id: "stock", label: "Stock", kind: "stock", x: 100, y: 100, detail: "", initialValue: 10, units: "people" },
      { id: "cloud", label: "Source", kind: "cloud", x: 200, y: 100, detail: "" },
      { id: "rate", label: "Rate", kind: "variable", x: 100, y: 200, detail: "", equation: "2", units: "people/month" },
      { id: "duration", label: "Duration", kind: "variable", x: 200, y: 200, detail: "", equation: "0.3", units: "month" },
    ];
    const edges = [{ id: "flow", from: "cloud", to: "stock", kind: "flow", label: "Inflow", equation: "Rate", units: "people/month" }, { id: "causal", from: "rate", to: "flow", kind: "causal" }];
    const base = { sessionId: projectId, schemaVersion: 1, senderId: "verification", timestamp: new Date().toISOString() };
    await rpc("studio_apply_operation", { project_id: projectId, operation: { ...base, id: randomUUID(), kind: "import_snapshot", baseRevision: 0, snapshot: { title: "Estimation verification", nodes, edges } } });
    const op = { ...base, id: randomUUID(), kind: "estimate_parameters", baseRevision: 1, expectedModelSettings: settings, parameterValues: { rate: 4, duration: 0.5 } };
    assert.equal(await rpc("studio_apply_parameter_estimates", { project_id: projectId, operation: op }), 2);
    assert.equal(await rpc("studio_apply_parameter_estimates", { project_id: projectId, operation: op }), 2);
    const loaded = await rpc("studio_load_project", { project_id: projectId });
    assert.equal(loaded.nodes.find(n => n.id === "rate").equation, "4");
    assert.equal(loaded.nodes.find(n => n.id === "duration").equation, "0.5");
    const failure = async (operation, expected) => {
      const response = await client.database.rpc("studio_apply_parameter_estimates", { project_id: projectId, operation });
      assert(response.error && expected.test(response.error.message), `Expected ${expected}, received ${response.error?.message ?? "success"}`);
    };
    await failure({ ...op, id: randomUUID() }, /REVISION_CONFLICT/);
    await failure({ ...op, id: randomUUID(), baseRevision: 2, parameterValues: { duration: 1, rate: "invalid" } }, /Invalid parameter/);
    const afterInvalid = await rpc("studio_load_project", { project_id: projectId });
    assert.equal(afterInvalid.revision, 2); assert.equal(afterInvalid.nodes.find(n => n.id === "duration").equation, "0.5");
    const estimation = { format: "kelger-estimation", version: 1,
      series: [{ id: "observed", targetId: "stock", measurement: "point", units: "people", weight: "1", scale: "", rows: [{ time: "1.125", end: "", value: "14.5" }, { time: "2", end: "", value: "" }] }],
      parameters: [{ id: "rate", start: "2", min: "0", max: "10" }],
      options: { maxEvaluations: "1500", parameterTolerance: "0.000001", errorTolerance: "0.00000001" },
      lastFit: { parameters: [{ id: "rate", label: "Rate", original: 2, start: 2, min: 0, max: 10, estimated: 4 }], status: "converged", modelRevision: 2, occurredAt: new Date().toISOString() } };
    const save = { target_project: projectId, expected_revision: 0, save_id: randomUUID(), document: estimation };
    const scoped = { format: estimation.format, version: 2, options: estimation.options, legacyLastFit: null, legacyParameters: [], series: [
      { ...estimation.series[0], parameters: estimation.parameters, lastFit: { ...estimation.lastFit, seriesId: "observed" }, result: null },
      { ...estimation.series[0], id: "second", parameters: [{ ...estimation.parameters[0], max: "20" }], lastFit: { ...estimation.lastFit, seriesId: "second", parameters: [{ ...estimation.lastFit.parameters[0], estimated: 9 }] }, result: null },
      { ...estimation.series[0], id: "new", parameters: [], lastFit: null, result: null },
    ] };
    // Exercise complete graph/report persistence across chunk boundaries, independent of the optimiser tests.
    const times = Array.from({ length: 201 }, (_, i) => i / 100);
    scoped.series[0].result = { status: "converged", setupKey: "{}", occurredAt: new Date().toISOString(), elapsedMs: 12,
      evaluations: 10, invalidEvaluations: 0, baselineError: 1, fittedError: 0,
      parameters: scoped.series[0].lastFit.parameters,
      snapshot: { revision: 2, nodes: afterInvalid.nodes, edges, settings: { ...settings, savePer: settings.timeStep } },
      comparisons: [{ id: "observed", target: { id: "stock", label: "Stock", kind: "stock" }, units: "people", measurement: "point", weight: 1, scale: 1,
        times, baseline: times.map(t => 10 + 2 * t), fitted: times.map(t => 10 + 4 * t), baselineRmse: 1, fittedRmse: 0,
        observations: [{ time: 0, value: 10, baseline: 10, fitted: 10 }, { time: 2, value: 18, baseline: 14, fitted: 18 }] }] };
    save.document = scoped;
    assert.equal(await rpc("studio_save_estimation_workspace_v3", save), 1);
    assert.equal(await rpc("studio_save_estimation_workspace_v3", save), 1);
    const staleSave = await client.database.rpc("studio_save_estimation_workspace_v3", { ...save, save_id: randomUUID() });
    assert(staleSave.error && /ESTIMATION_REVISION_CONFLICT/.test(staleSave.error.message), `Stale estimation save: ${JSON.stringify(staleSave.error ?? { unexpectedSuccess: staleSave.data })}`);
    await client.auth.signOut();
    const reopened = await client.auth.signInWithPassword({ email, password });
    assert(!reopened.error, "Returning-session sign-in must succeed.");
    const restored = await rpc("studio_load_estimation_workspace_v3", { target_project: projectId });
    assert.equal(restored.revision, 1); assert.deepEqual(restored.document, scoped);
    const oldSave = await client.database.rpc("studio_save_estimation_workspace", { ...save, expected_revision: 1, save_id: randomUUID(), document: estimation });
    assert(oldSave.error && /Reload this page/.test(oldSave.error.message), "Old open tabs cannot overwrite scoped setups.");
    assert.equal((await rpc("studio_load_project", { project_id: projectId })).revision, 2);
    console.log("PASS: per-series observations, bounds, full graphs and fits survive sign-out/sign-in; new series stay empty; old-tab writes are blocked");
    await rpc("studio_configure_project", { project_id: projectId, settings: { privacy: "shared" } });
    const other = createClient({ baseUrl: process.env.NEXT_PUBLIC_INSFORGE_URL, anonKey: process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY });
    const otherSignup = await other.auth.signUp({ email: `estimation-other-${randomUUID()}@example.invalid`, password: `${randomUUID()}aA1!`, name: "Collaboration verification" });
    assert(!otherSignup.error && otherSignup.data?.accessToken);
    const shared = await other.database.rpc("studio_load_estimation_workspace_v3", { target_project: projectId });
    assert(!shared.error); assert.deepEqual(shared.data, restored, "Editors must see the same observations, bounds and complete results.");
    const sharedRows = await other.database.from("studio_estimation_observations").select("series_id").eq("project_id", projectId).limit(10);
    assert(!sharedRows.error && sharedRows.data.length > 0, "RLS must allow the canonical shared observation rows.");
    const directWrite = await other.database.from("studio_estimation_observations").delete().eq("project_id", projectId);
    assert(directWrite.error, "Direct observation writes must be denied.");
    const waitEvent = (event) => {
      let handler, timer;
      const received = [];
      const promise = new Promise((resolve, reject) => {
        // Match the app's isRealtimeChannelMessage normalisation of system event metadata.
        handler = message => { received.push({ keys: Object.keys(message), meta: message.meta }); if (message.meta?.channel?.replace(/^realtime:/, "") === `studio:${projectId}`) { clearTimeout(timer); client.realtime.off(event, handler); resolve(); } };
        client.realtime.on(event, handler);
        timer = setTimeout(() => { client.realtime.off(event, handler); reject(new Error(`Missing realtime ${event}; received metadata: ${JSON.stringify(received)}`)); }, 15000);
      });
      // Attach rejection handling immediately while the mutation is in flight.
      promise.catch(() => {});
      return promise;
    };
    try {
      const subscribed = await client.realtime.subscribe(`studio:${projectId}`);
      assert(subscribed.ok, "The owner must subscribe to the project channel.");
      const changed = waitEvent("estimation_changed");
      const edited = structuredClone(scoped); edited.options.maxEvaluations = "700"; edited.series[0].rows[0].value = "15"; edited.series[0].parameters[0].max = "30";
      const saved = await other.database.rpc("studio_save_estimation_workspace_v3", { ...save, expected_revision: 1, save_id: randomUUID(), document: edited });
      assert(!saved.error, saved.error?.message); assert.equal(saved.data, 2);
      await changed;
      assert.deepEqual((await rpc("studio_load_estimation_workspace_v3", { target_project: projectId })).document, edited);
      await failure({ ...op, id: randomUUID(), baseRevision: 2, expectedEstimationRevision: 1 }, /ESTIMATION_REVISION_CONFLICT/);
      const modelChanged = waitEvent("project_changed");
      const applied = await other.database.rpc("studio_apply_parameter_estimates", { project_id: projectId, operation: { ...op, id: randomUUID(), baseRevision: 2, expectedEstimationRevision: 2, parameterValues: { rate: 6 } } });
      assert(!applied.error, applied.error?.message); assert.equal(applied.data, 3);
      await modelChanged;
      assert.equal((await rpc("studio_load_project", { project_id: projectId })).nodes.find(n => n.id === "rate").equation, "6");
      console.log("PASS: two authenticated editors share every input and complete outputs; realtime delivers estimation and applied-model changes; stale application is rejected");
    } finally { client.realtime.disconnect(); other.realtime.disconnect(); }
    await rpc("studio_configure_project", { project_id: projectId, settings: { privacy: "private" } });
    const forbidden = await other.database.rpc("studio_load_estimation_workspace_v3", { target_project: projectId });
    assert(forbidden.error && /unavailable|permission|forbidden/i.test(forbidden.error.message));
    await other.auth.signOut();
    console.log("PASS: private-project access and direct-write denial");
    await rpc("studio_configure_project", { project_id: projectId, settings: { model_settings: { ...settings, finalTime: 12 } } });
    await failure({ ...op, id: randomUUID(), baseRevision: 3 }, /time settings changed/);
    console.log("PASS: authenticated project import, parameter application/replay, atomic rollback, revision and time-setting conflicts");
  } finally {
    if (created) await rpc("studio_delete_project", { project_id: projectId });
    await client.auth.signOut();
  }
  const after = query(`select count(*)::integer as remaining from public.studio_projects where id='${projectId}'`);
  assert.equal(after.rows[0].remaining, 0);
  console.log("PASS: test project removed; delete the disposable backend branch to remove its synthetic account");
}
