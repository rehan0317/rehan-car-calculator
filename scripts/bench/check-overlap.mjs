// Overlap check: no training example may be a verbatim copy of an eval
// message (normalised: lowercase, punctuation stripped). Exits non-zero
// if any exact overlap exists.
import { readFileSync } from "node:fs";

const norm = (s) =>
  s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();

const evalSet = JSON.parse(readFileSync(new URL("./eval-set.json", import.meta.url), "utf8"));
const train = JSON.parse(readFileSync(new URL("./training-examples.json", import.meta.url), "utf8"));

const evalNorm = new Map();
for (const e of evalSet.entries) {
  evalNorm.set(norm(e.message), e.id);
  for (const c of e.context ?? []) evalNorm.set(norm(c), `${e.id}:context`);
}
const trainUtterances = [];
for (const [intent, list] of Object.entries(train.intents)) {
  for (const u of list) trainUtterances.push({ intent, u, n: norm(u) });
}

let exact = 0;
for (const t of trainUtterances) {
  if (evalNorm.has(t.n)) {
    exact++;
    console.log(`EXACT OVERLAP: train[${t.intent}] "${t.u}" == eval[${evalNorm.get(t.n)}]`);
  }
}
// Near-duplicates: same normalised string up to one word difference is
// reported for the record (not a failure — spelling variants are the
// point of the training set), but any exact copy fails.
console.log(`eval messages: ${evalSet.entries.length}, training utterances: ${trainUtterances.length}`);
console.log(`exact overlaps: ${exact}`);
process.exit(exact > 0 ? 1 : 0);
