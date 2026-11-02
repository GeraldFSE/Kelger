import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("runs the rollback-only flow import rehearsal against the real migrations", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key, email text, email_verified boolean);
      create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
      create schema realtime;
      create table realtime.channels(pattern text, description text, enabled boolean);
      create table realtime.messages(channel_name text);
      create function realtime.channel_name() returns text language sql as $$select ''::text$$;
      create function realtime.publish(text,text,jsonb) returns void language sql as $$select$$;
    `);
    for (const name of ["20260914171358_nodal-backend.sql", "20260914173006_harden-model-records.sql", "20260916120000_arrows-into-flows.sql", "20261102090000_arrows-from-flows.sql"]) {
      await db.exec(readFileSync(fileURLToPath(new URL(`../../migrations/${name}`, import.meta.url)), "utf8"));
    }
    await db.exec(`insert into auth.users values ('00000000-0000-0000-0000-000000000001','owner@example.test',true);
      insert into studio_projects(id,owner_id,title) values ('existing','00000000-0000-0000-0000-000000000001','Existing');`);
    const sql = execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/test-flow-import.mjs", import.meta.url)), "--print-sql"], { encoding: "utf8" });
    await expect(db.exec(sql)).rejects.toThrow("FLOW_IMPORT_REHEARSAL_OK:");
    expect((await db.query("select id from studio_projects")).rows).toEqual([{ id: "existing" }]);
    expect((await db.query("select * from studio_edges")).rows).toEqual([]);
    const permissions = await db.query<{ allowed: boolean }>("select has_function_privilege('authenticated','studio_edge_source_check()','execute') as allowed");
    expect(permissions.rows[0].allowed).toBe(false);
  } finally { await db.close(); }
}, 30000);
