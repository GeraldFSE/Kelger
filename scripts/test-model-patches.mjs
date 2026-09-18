import { execFileSync } from "node:child_process";

function query(sql) {
  return JSON.parse(execFileSync("npx", ["-y", "@insforge/cli", "db", "query", sql, "--json"], { encoding: "utf8" }));
}
const definition = query("select pg_get_functiondef('public.studio_apply_operation(text,jsonb)'::regprocedure) as definition").rows[0].definition;
for (const kind of ["node", "edge"]) {
  const statement = definition.split("\n").find((line) => line.includes("update public.studio_" + kind + "s set data=data || (") && line.includes(kind + "Patch"));
  if (!statement) throw new Error("Missing patch update: " + kind);
  const expression = statement.split("data=data || ")[1].split(" where ")[0];
  const projectId = "patch-regression-" + crypto.randomUUID();
  const operation = JSON.stringify({ nodeId: "absent", edgeId: "absent", nodePatch: { label: "Name" }, edgePatch: { curve: 120 } });
  query("DO $test$ DECLARE project_id text := '" + projectId + "'; operation jsonb := '" + operation + "'; BEGIN " + statement + " END $test$;");
  const cases = kind === "edge" ? [
    [{ curve: 120 }, { curve: 120 }],
    [{ curve: -80 }, { curve: -80 }],
    [{ curve: null }, { curve: null }],
    [{ label: "Birth rate", equation: "population * fraction" }, { label: "Birth rate", equation: "population * fraction" }],
    [{ id: "bad", from: "bad", to: "bad", curve: 42 }, { curve: 42 }],
  ] : [
    [{ label: "Population", equation: "100" }, { label: "Population", equation: "100" }],
    [{ id: "bad", kind: "cloud", x: 999, y: 999, units: "deer" }, { units: "deer" }],
  ];
  for (const [patch, expected] of cases) {
    const payload = JSON.stringify({ [kind + "Patch"]: patch }).replaceAll("'", "''");
    const result = query("select " + expression + " as patch from (select '" + payload + "'::jsonb as operation) fixture").rows[0].patch;
    const canonical = (value) => JSON.stringify(Object.entries(value).sort());
    if (canonical(result) !== canonical(expected)) throw new Error("Patch mismatch: " + kind);
  }
  console.log(kind + " update: deployed SQL compiles; " + cases.length + " patch cases passed");
}
