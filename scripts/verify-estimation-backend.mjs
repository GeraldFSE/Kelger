import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@insforge/sdk";

// Read-only by default. --rehearse uses real sign-in on a disposable backend branch only.
process.loadEnvFile(".env.local");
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
  to_regclass('public.studio_public_profiles') is not null as creator_profiles`);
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
    await rpc("studio_configure_project", { project_id: projectId, settings: { model_settings: { ...settings, finalTime: 12 } } });
    await failure({ ...op, id: randomUUID(), baseRevision: 2 }, /time settings changed/);
    console.log("PASS: authenticated project import, parameter application/replay, atomic rollback, revision and time-setting conflicts");
  } finally {
    if (created) await rpc("studio_delete_project", { project_id: projectId });
    await client.auth.signOut();
  }
  const after = query(`select count(*)::integer as remaining from public.studio_projects where id='${projectId}'`);
  assert.equal(after.rows[0].remaining, 0);
  console.log("PASS: test project removed; delete the disposable backend branch to remove its synthetic account");
}
