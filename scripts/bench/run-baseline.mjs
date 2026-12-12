// Baseline runner (control): runs the CURRENT keyword scorer
// (src/lib/assistant.ts, bundled to JS with esbuild — no src/ edits)
// over eval-set.json with the fixed mock data + REAL seed places/routes.
// Writes baseline-results.json. Run: node run-baseline.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

const benchDir = new URL("./", import.meta.url);
const readJson = (p) => JSON.parse(readFileSync(new URL(p, benchDir), "utf8"));

const evalSet = readJson("./eval-set.json");
const mock = readJson("./mock-data.json");
const places = JSON.parse(readFileSync(new URL("../../public/data/places.json", benchDir), "utf8"));
const routes = JSON.parse(readFileSync(new URL("../../public/data/routes-seed.json", benchDir), "utf8"));

const { handleHelperMessage, createHelperContext } = await import("./.assistant-bundle.mjs");

const data = { ...mock, places, routes, routeOverrides: [] };
const results = [];
let correct = 0;

for (const e of evalSet.entries) {
  const ctx = createHelperContext();
  for (const c of e.context ?? []) handleHelperMessage(c, data, ctx);
  const t0 = performance.now();
  const action = handleHelperMessage(e.message, data, ctx);
  const ms = performance.now() - t0;
  const text = action.type === "answer" ? action.text : "";
  let pass;
  let detail;
  if (e.expectedAction) {
    pass = action.type === e.expectedAction;
    detail = `action=${action.type}`;
  } else {
    pass = text.includes(e.expectedAnswerContains);
    detail = `answer=${JSON.stringify(text)}`;
  }
  if (pass) correct++;
  results.push({ id: e.id, message: e.message, expectedIntent: e.expectedIntent, expectedAnswerContains: e.expectedAnswerContains, expectedAction: e.expectedAction ?? null, predictedAction: action.type, answer: text, pass, latencyMs: +ms.toFixed(3) });
}

const out = {
  candidate: "keyword-baseline",
  total: evalSet.entries.length,
  correct,
  accuracy: +(correct / evalSet.entries.length).toFixed(4),
  avgLatencyMs: +(results.reduce((s, r) => s + r.latencyMs, 0) / results.length).toFixed(3),
  results,
};
writeFileSync(new URL("./baseline-results.json", benchDir), JSON.stringify(out, null, 2));
console.log(`baseline: ${correct}/${evalSet.entries.length} = ${(out.accuracy * 100).toFixed(1)}%, avg ${out.avgLatencyMs} ms`);
for (const r of results.filter((x) => !x.pass)) console.log(`  FAIL ${r.id} [${r.expectedIntent}] "${r.message}" -> ${r.predictedAction}: ${r.answer.slice(0, 160)}`);
