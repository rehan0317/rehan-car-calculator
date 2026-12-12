// Aggregate the three result files into results.json + the numbers for
// results.md. Run: node aggregate.mjs
import { readFileSync, writeFileSync } from "node:fs";

const benchDir = new URL("./", import.meta.url);
const readJson = (p) => JSON.parse(readFileSync(new URL(p, benchDir), "utf8"));
const evalSet = readJson("./eval-set.json");
const byId = Object.fromEntries(evalSet.entries.map((e) => [e.id, e]));

function breakdown(results) {
  const pick = (pred) => results.filter((r) => pred(byId[r.id]));
  const acc = (rows) => (rows.length ? +(rows.filter((r) => r.pass).length / rows.length).toFixed(4) : null);
  const all = results;
  const ru = pick((e) => e.romanUrdu);
  const hard = pick((e) => e.hard);
  const en = pick((e) => !e.romanUrdu);
  return {
    overall: { n: all.length, correct: all.filter((r) => r.pass).length, acc: acc(all) },
    romanUrdu: { n: ru.length, correct: ru.filter((r) => r.pass).length, acc: acc(ru) },
    hard: { n: hard.length, correct: hard.filter((r) => r.pass).length, acc: acc(hard) },
    english: { n: en.length, correct: en.filter((r) => r.pass).length, acc: acc(en) },
  };
}

const baseline = readJson("./baseline-results.json");
const nlp = readJson("./nlp-results.json");
const minilm = readJson("./minilm-results.json");

const out = {
  generated: "2026-11-27",
  evalSet: { entries: evalSet.entries.length, romanUrdu: evalSet.entries.filter((e) => e.romanUrdu).length, hard: evalSet.entries.filter((e) => e.hard).length },
  candidates: {
    "keyword-baseline": { ...breakdown(baseline.results), avgLatencyMs: baseline.avgLatencyMs },
    "nlpjs": { ...breakdown(nlp.results), avgLatencyMs: nlp.avgPredictMs, trainMs: nlp.trainMs },
    "minilm-l6-v2-q8": { ...breakdown(minilm.results), avgLatencyMs: minilm.avgQueryMs, loadMs: minilm.loadMs, centroidMs: minilm.centroidMs },
  },
  perMessage: evalSet.entries.map((e) => ({
    id: e.id,
    message: e.message,
    expectedIntent: e.expectedIntent,
    hard: e.hard,
    romanUrdu: e.romanUrdu,
    baseline: { pass: baseline.results.find((r) => r.id === e.id).pass, action: baseline.results.find((r) => r.id === e.id).predictedAction },
    nlpjs: { pass: nlp.results.find((r) => r.id === e.id).pass, predicted: nlp.results.find((r) => r.id === e.id).predictedIntent, raw: nlp.results.find((r) => r.id === e.id).rawIntent, score: nlp.results.find((r) => r.id === e.id).score },
    minilm: { pass: minilm.results.find((r) => r.id === e.id).pass, predicted: minilm.results.find((r) => r.id === e.id).predictedIntent, topScore: minilm.results.find((r) => r.id === e.id).topScore },
  })),
};
writeFileSync(new URL("./results.json", benchDir), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.candidates, null, 2));
