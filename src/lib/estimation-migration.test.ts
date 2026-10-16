import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const sql = (name: string) => readFileSync(fileURLToPath(new URL(`../../migrations/${name}`, import.meta.url)), "utf8");
const owner = "00000000-0000-0000-0000-000000000001";
let db: PGlite;
const operation = (values: Record<string, unknown> = { rate: 4, duration: 0.5 }) => ({ id: "fit-1", sessionId: "p1", schemaVersion: 1, kind: "estimate_parameters", baseRevision: 7, expectedModelSettings: {}, parameterValues: values });
const apply = (op = operation()) => db.query<{ revision: number }>("select studio_apply_parameter_estimates('p1',$1::jsonb) as revision", [JSON.stringify(op)]);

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
});
