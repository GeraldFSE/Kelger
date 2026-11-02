// Integration rehearsal against the CLI-linked backend. All writes roll back.
// Optional argument: a Kelger export to replay in its original and reverse order.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const fixture = {
  title: "Flow import regression",
  nodes: ["source", "stock", "rate"].map((id) => ({
    id, kind: id === "stock" ? "stock" : "variable", label: id, x: 0, y: 0,
  })),
  edges: [
    { id: "arrow", from: "rate", to: "flow", kind: "causal" },
    { id: "outgoing", from: "flow", to: "rate", kind: "causal", curve: 40, polarity: "+" },
    { id: "flow", from: "source", to: "stock", kind: "flow" },
  ],
};
const printSql = process.argv.includes("--print-sql");
const inputPath = process.argv.slice(2).find((arg) => arg !== "--print-sql");
const imported = inputPath ? JSON.parse(readFileSync(inputPath, "utf8")) : fixture;
const literal = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
const project = `flow-test-${randomUUID()}`;
const pass = "FLOW_IMPORT_REHEARSAL_OK";
const sql = `do $test$
declare
  actor uuid;
  model jsonb;
  edge jsonb;
  node jsonb;
begin
  select owner_id into actor from public.studio_projects limit 1;
  if actor is null then raise exception 'Test requires one existing project owner'; end if;
  insert into public.studio_projects(id,owner_id,title) values
    ('${project}',actor,'Flow import regression'),
    ('${project}-other',actor,'Cross-project regression');

  -- Match the import RPC's row writes, including edge-order independence.
  -- CLI SQL cannot impersonate a user, so this tests persistence, not auth/RPC transport.
  for model in select value from jsonb_array_elements(jsonb_build_array(
    ${literal(imported)},
    jsonb_set(${literal(imported)}, '{edges}', (select jsonb_agg(value order by ordinal desc) from jsonb_array_elements(${literal(imported.edges)}) with ordinality a(value,ordinal))),
    jsonb_set(${literal(fixture)}, '{edges}', (select jsonb_agg(value order by ordinal desc) from jsonb_array_elements(${literal(fixture.edges)}) with ordinality a(value,ordinal))),
    ${literal(fixture)}
  )) loop
    set constraints all deferred;
    delete from public.studio_edges where session_id='${project}';
    delete from public.studio_nodes where session_id='${project}';
    for node in select value from jsonb_array_elements(model->'nodes') loop
      insert into public.studio_nodes values ('${project}',node->>'id',node);
    end loop;
    for edge in select value from jsonb_array_elements(model->'edges') loop
      insert into public.studio_edges values ('${project}',edge->>'id',edge->>'from',edge->>'to',edge);
    end loop;
    set constraints all immediate;
    if (select count(*) from public.studio_nodes where session_id='${project}') <> jsonb_array_length(model->'nodes')
      or (select count(*) from public.studio_edges where session_id='${project}') <> jsonb_array_length(model->'edges') then
      raise exception 'Import did not preserve all nodes and edges';
    end if;
    if (select jsonb_agg(data order by id) from public.studio_edges where session_id='${project}') is distinct from
      (select jsonb_agg(value order by value->>'id') from jsonb_array_elements(model->'edges')) then
      raise exception 'Import did not preserve edge equations and attributes';
    end if;
  end loop;

  -- Missing targets, non-flow edges, cross-project targets and physical flows
  -- targeting another flow must still fail with a foreign-key violation.
  insert into public.studio_nodes values ('${project}-other','foreign',
    '{"id":"foreign","kind":"stock","label":"Foreign","x":0,"y":0}'::jsonb);
  insert into public.studio_nodes values ('${project}-other','boundary',
    '{"id":"boundary","kind":"cloud","label":"Boundary","x":0,"y":0}'::jsonb);
  insert into public.studio_edges values ('${project}-other','foreign-flow','boundary','foreign',
    '{"id":"foreign-flow","kind":"flow","from":"boundary","to":"foreign"}'::jsonb);
  for edge in select value from jsonb_array_elements('[
    {"id":"bad","from":"stock","to":"missing","kind":"causal"},
    {"id":"bad","from":"stock","to":"foreign","kind":"causal"},
    {"id":"bad","from":"stock","to":"arrow","kind":"causal"},
    {"id":"bad","from":"stock","to":"flow","kind":"flow"},
    {"id":"bad","from":"missing","to":"rate","kind":"causal"},
    {"id":"bad","from":"foreign","to":"rate","kind":"causal"},
    {"id":"bad","from":"foreign-flow","to":"rate","kind":"causal"},
    {"id":"bad","from":"arrow","to":"rate","kind":"causal"},
    {"id":"bad","from":"flow","to":"source","kind":"flow"}
  ]'::jsonb) loop
    begin
      insert into public.studio_edges values ('${project}',edge->>'id',edge->>'from',edge->>'to',edge);
      raise exception 'Invalid arrow was accepted: %',edge;
    exception when foreign_key_violation then null;
    end;
  end loop;
  begin
    update public.studio_edges set data=jsonb_set(data,'{kind}','"causal"') where session_id='${project}' and id='flow';
    raise exception 'Referenced flow was allowed to become a causal arrow';
  exception when foreign_key_violation then null;
  end;

  -- Isolate source integrity: no incoming arrow may mask a broken source check.
  delete from public.studio_edges where session_id='${project}' and id='arrow';
  begin
    update public.studio_edges set data=jsonb_set(data,'{kind}','"causal"') where session_id='${project}' and id='flow';
    raise exception 'Source flow was allowed to change kind';
  exception when foreign_key_violation then null;
  end;
  delete from public.studio_edges where session_id='${project}' and id='flow';
  if exists(select 1 from public.studio_edges where session_id='${project}') then
    raise exception 'Deleting a source flow left outgoing arrows';
  end if;
  for edge in select value from jsonb_array_elements(${literal(fixture.edges)}) loop
    set constraints all deferred;
    insert into public.studio_edges values ('${project}',edge->>'id',edge->>'from',edge->>'to',edge);
  end loop;
  set constraints all immediate;

  -- Target-node deletion must cascade through its incoming flow to causal arrows.
  delete from public.studio_nodes where session_id='${project}' and id='stock';
  if exists(select 1 from public.studio_edges where session_id='${project}') then
    raise exception 'Deleting a target node left dangling edges';
  end if;
  -- Confirm ordinary incoming causal arrows also disappear with their target.
  insert into public.studio_edges values ('${project}','plain','source','rate',
    '{"id":"plain","from":"source","to":"rate","kind":"causal"}');
  delete from public.studio_nodes where session_id='${project}' and id='rate';
  if exists(select 1 from public.studio_edges where session_id='${project}') then
    raise exception 'Deleting a causal target left dangling arrows';
  end if;
  raise exception '${pass}: imports, reversed order, exact edge data, invalid targets, and cascades passed; all writes rolled back';
end $test$;`;
if (printSql) { console.log(sql); process.exit(0); }
const result = spawnSync("npx", ["-y", "@insforge/cli", "db", "query", sql, "--json"], { encoding: "utf8" });
const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
if (result.status !== 0 && output.includes(`${pass}:`)) {
  console.log(`${pass}: original/reversed imports (${imported.nodes.length} nodes, ${imported.edges.length} edges), integrity and deletion checks passed. All writes rolled back.`);
} else {
  console.error(output);
  process.exitCode = 1;
}
