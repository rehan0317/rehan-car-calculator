// NLP.js runner: trains node-nlp (NlpManager) on training-examples.json
// (the SAME examples MiniLM uses) and predicts each eval message.
// Writes nlp-results.json. Run: node run-nlp.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { NlpManager } from "node-nlp";

const benchDir = new URL("./", import.meta.url);
const readJson = (p) => JSON.parse(readFileSync(new URL(p, benchDir), "utf8"));
const evalSet = readJson("./eval-set.json");
const train = readJson("./training-examples.json");

const manager = new NlpManager({ languages: ["en"], forceNER: false, nlu: { log: false } });
for (const [intent, list] of Object.entries(train.intents)) {
  for (const u of list) manager.addDocument("en", u, intent);
}
const tTrain0 = performance.now();
await manager.train();
const trainMs = performance.now() - tTrain0;

const results = [];
let correct = 0;
let totalPredictMs = 0;
for (const e of evalSet.entries) {
  const t0 = performance.now();
  const res = await manager.process("en", e.message);
  const ms = performance.now() - t0;
  totalPredictMs += ms;
  // node-nlp returns intent 'None' when nothing clears its threshold;
  // functionally that IS an "unknown" answer, so map it (raw kept).
  const rawIntent = res.intent;
  const predicted = rawIntent === "None" ? "unknown" : rawIntent;
  const pass = predicted === e.expectedIntent;
  if (pass) correct++;
  results.push({
    id: e.id,
    message: e.message,
    expectedIntent: e.expectedIntent,
    predictedIntent: predicted,
    rawIntent,
    score: +(res.score ?? 0).toFixed(4),
    top3: (res.classifications ?? []).slice(0, 3).map((c) => ({ intent: c.intent, score: +c.score.toFixed(4) })),
    pass,
    latencyMs: +ms.toFixed(3),
  });
}

const out = {
  candidate: "nlpjs",
  total: evalSet.entries.length,
  correct,
  accuracy: +(correct / evalSet.entries.length).toFixed(4),
  trainMs: +trainMs.toFixed(0),
  avgPredictMs: +(totalPredictMs / results.length).toFixed(3),
  note: "rawIntent 'None' (below node-nlp threshold) is mapped to 'unknown' for scoring; raw value kept per row.",
  results,
};
writeFileSync(new URL("./nlp-results.json", benchDir), JSON.stringify(out, null, 2));
console.log(`nlpjs: ${correct}/${evalSet.entries.length} = ${(out.accuracy * 100).toFixed(1)}%, train ${out.trainMs} ms, avg predict ${out.avgPredictMs} ms`);
for (const r of results.filter((x) => !x.pass)) console.log(`  FAIL ${r.id} [exp ${r.expectedIntent}] "${r.message}" -> ${r.predictedIntent} (raw ${r.rawIntent}, score ${r.score})`);
