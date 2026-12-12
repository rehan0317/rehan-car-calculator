// MiniLM runner: @huggingface/transformers, Xenova/all-MiniLM-L6-v2,
// dtype q8, device wasm. Embeds the SAME training examples as NLP.js,
// builds one centroid vector per intent, then classifies each eval
// message by cosine similarity (top-1). Writes minilm-results.json.
// Run: node run-minilm.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { pipeline } from "@huggingface/transformers";

const benchDir = new URL("./", import.meta.url);
const readJson = (p) => JSON.parse(readFileSync(new URL(p, benchDir), "utf8"));
const evalSet = readJson("./eval-set.json");
const train = readJson("./training-examples.json");

const tLoad0 = performance.now();
const extractor = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
  dtype: "q8",
  device: "cpu", // Node has no 'wasm' device (cuda/webgpu/cpu only); cpu = onnxruntime-node, same single-threaded CPU path as WASM in the browser build
  progress_callback: (p) => {
    if (p.status === "downloading" || p.status === "progress") {
      process.stdout.write(`\r[download] ${p.file ?? ""} ${p.progress?.toFixed?.(1) ?? ""}%   `);
    }
  },
});
const loadMs = performance.now() - tLoad0;
process.stdout.write("\n");

async function embed(text) {
  const out = await extractor(text, { pooling: "mean", normalize: true });
  return out.tolist()[0];
}

function cosine(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += a[i] * b[i];
  return d; // both sides L2-normalised
}

// One centroid per intent: mean of its example vectors, re-normalised.
const centroids = {};
const tCent0 = performance.now();
for (const [intent, list] of Object.entries(train.intents)) {
  const vecs = [];
  for (const u of list) vecs.push(await embed(u));
  const dim = vecs[0].length;
  const mean = new Array(dim).fill(0);
  for (const v of vecs) for (let i = 0; i < dim; i++) mean[i] += v[i] / vecs.length;
  const n = Math.sqrt(mean.reduce((s, x) => s + x * x, 0));
  centroids[intent] = mean.map((x) => x / n);
}
const centroidMs = performance.now() - tCent0;
console.log(`centroids: ${Object.keys(centroids).length} intents, ${centroidMs.toFixed(0)} ms, dim ${centroids[Object.keys(centroids)[0]].length}`);

const results = [];
let correct = 0;
let totalQueryMs = 0;
for (const e of evalSet.entries) {
  const t0 = performance.now();
  const v = await embed(e.message);
  const ms = performance.now() - t0;
  totalQueryMs += ms;
  const scored = Object.entries(centroids)
    .map(([intent, c]) => ({ intent, sim: cosine(v, c) }))
    .sort((a, b) => b.sim - a.sim);
  const predicted = scored[0].intent;
  const pass = predicted === e.expectedIntent;
  if (pass) correct++;
  results.push({
    id: e.id,
    message: e.message,
    expectedIntent: e.expectedIntent,
    predictedIntent: predicted,
    topScore: +scored[0].sim.toFixed(4),
    top3: scored.slice(0, 3).map((s) => ({ intent: s.intent, sim: +s.sim.toFixed(4) })),
    pass,
    latencyMs: +ms.toFixed(3),
  });
}

const out = {
  candidate: "minilm-l6-v2-q8",
  total: evalSet.entries.length,
  correct,
  accuracy: +(correct / evalSet.entries.length).toFixed(4),
  loadMs: +loadMs.toFixed(0),
  centroidMs: +centroidMs.toFixed(0),
  avgQueryMs: +(totalQueryMs / results.length).toFixed(3),
  results,
};
writeFileSync(new URL("./minilm-results.json", benchDir), JSON.stringify(out, null, 2));
console.log(`minilm: ${correct}/${evalSet.entries.length} = ${(out.accuracy * 100).toFixed(1)}%, load ${out.loadMs} ms, avg query ${out.avgQueryMs} ms`);
for (const r of results.filter((x) => !x.pass)) console.log(`  FAIL ${r.id} [exp ${r.expectedIntent}] "${r.message}" -> ${r.predictedIntent} (sim ${r.topScore})`);
