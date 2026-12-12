# Helper v3 benchmark — decisive test (report §4)

**Date:** 27 November 2026. **Run on:** this VM (Node v24.22.1, Linux x64), all in
Node — no phone involved, per the report. **Pass bar (decided BEFORE running):**
a candidate ships only if it beats the keyword baseline by a clear margin on the
Roman Urdu messages; ties go to the lighter one.

## Verdict — ship nothing new

**Neither candidate beats the baseline. Both are worse on every slice.**
Per the pre-decided rule, no model ships. The honest answer is the report §4
fallback: keep the deterministic keyword scorer, fix its three known bugs, and
add teach mode as stored Q&A pairs matched by the existing fuzzy matcher.

| Candidate | Overall | Roman Urdu only | Hard cases only | Avg latency / query |
|---|---|---|---|---|
| **Keyword baseline (current scorer)** | **55/58 — 94.8%** | **53/56 — 94.6%** | **5/8 — 62.5%** | 12.5 ms |
| NLP.js (node-nlp 5.0.0-alpha.5) | 48/58 — 82.8% | 47/56 — 83.9% | 4/8 — 50.0% | 3.2 ms (train 704 ms) |
| MiniLM-L6-v2 q8 (@huggingface/transformers 4.3.2) | 42/58 — 72.4% | 41/56 — 73.2% | 3/8 — 37.5% | 8.6 ms (first load 18,969 ms incl. ~23 MB download; centroids 3,395 ms) |

## What was measured

- **Eval set:** `eval-set.json` — 58 messages (56 Roman Urdu + 2 plain-English
  controls), written BEFORE any candidate ran. Expected answers were derived by
  hand from `assistant.ts` + `summary.ts` + `odometer.ts` + the real seed files
  (`public/data/places.json` 206 places, `routes-seed.json` 205 routes), not by
  running the code. 8 entries are marked hard: typos (`Sumry btao`, `Lahor`),
  shortenings (`kr`, `skta`, `btao`, `k`), no-shared-word paraphrase
  (`hamza ka hisab kitna bacha` → driver-owed), near-miss opposites
  (`Lahore ka bill nahi kitna`, `btao` vs `hatao`). 3 entries have context
  (a prior bill message fed first through a fresh `createHelperContext()`).
- **Mock data:** `mock-data.json` — fixed for all candidates: trips Lahore
  482 km / Rs 21,666, Jhang 185 km / Rs 8,155, Sahiwal 94 km / Rs 4,042;
  settlement Hamza covering Sahiwal only (pending = Lahore + Jhang);
  expenses oil 500 + maintenance 2000 + tyre 3000 = Rs 5,500; settings rate 43,
  petrol 319, avg 12 km/L, odo 50000 → 50802, car given 2026-10-24.
- **Training examples:** `training-examples.json` — 204 utterances, 6 per intent
  × 34 intents, written by hand from `assistant.ts` keywords + `HELPER_CHIPS`
  language. The SAME examples trained both NLP.js and MiniLM, so the comparison
  is fair.
- **Overlap check:** `check-overlap.mjs` — normalised exact-match comparison of
  all 204 training utterances against all 58 eval messages (+ contexts):
  **0 exact overlaps.** Near-variants exist by design (e.g. training
  `kaise ho` vs eval `kasa ho` — different spellings of the same greeting, which
  is exactly what a classifier must learn); none is a verbatim copy.
- **Baseline scoring:** the returned answer must contain `expectedAnswerContains`
  (or, for command intents, the returned action type must equal
  `expectedAction`). NLP.js / MiniLM scoring: top-1 predicted intent vs
  `expectedIntent`. Raw per-message predictions: `results.json`
  (and `baseline-results.json`, `nlp-results.json`, `minilm-results.json`).

## Per-message failures

### Baseline (3 fails — all hard cases)
- `04` summary — "Sumry btao" → "I didn't understand that." (known bug:
  `fuzzyWord` length guard `|5−7|=2 > 1` rejects `sumry` before Levenshtein.)
- `07` driver-owed — "hamza ka hisab kitna bacha" → summary answer
  ("Saving so far: Rs 1,700…"). Mechanism: `bacha` fuzzy-matches `bachat`
  (Levenshtein 1) so the summary branch fires first.
- `19` unknown — "Lahore ka bill nahi kitna" → Lahore bill answer. The scorer
  has no negation handling; `nahi` is ignored.

### NLP.js (10 fails)
- `04` summary — "Sumry btao" → unknown (raw `None`)
- `07` driver-owed — "hamza ka hisab kitna bacha" → unknown (raw `None`)
- `19` unknown — "Lahore ka bill nahi kitna" → bill (score 0.9994)
- `22` trip-search — "Lahore" (bare place) → unknown (raw `None`)
- `31` expense — "sab se bara kharcha konsa hai" → longest-trip (0.8219)
- `33` deal — "Hamza ki settlement batao" → driver (0.713)
- `45` add-expense — "expense 500 oil" → delete-expense (0.6225)
- `47` delete-trip — "Lahore wali trip hatao" → unknown (raw `None`)
- `49` unknown — "Train kr skta ho khud ko?" → smalltalk (0.7874)
- `58` trip-count — "How many trips are there?" → unknown (raw `None`)

Note: node-nlp returns intent `None` (score shown as 1) when nothing clears its
threshold. `None` was mapped to `unknown` for scoring (raw value kept per row
in `nlp-results.json`); that mapping HELPED NLP.js on the unknown entries
(04, 07, 22, 47, 58 would otherwise be unclassifiable) and it still lost.

### MiniLM-L6-v2 q8 (16 fails)
- `01` summary — "saving summary batao" → unknown (sim 0.4899)
- `04` summary — "Sumry btao" → unknown (0.4523)
- `07` driver-owed — "hamza ka hisab kitna bacha" → summary (0.737)
- `19` unknown — "Lahore ka bill nahi kitna" → bill (0.7528)
- `20` trip-count — "kitni trips hain" → pending (0.766)
- `31` expense — "sab se bara kharcha konsa hai" → shortest-trip (0.7629)
- `33` deal — "Hamza ki settlement batao" → unknown (0.604)
- `40` smalltalk — "kasa ho" → expense (0.6734)
- `42` smalltalk — "tum kaun ho" → capabilities (0.8156)
- `45` add-expense — "expense 500 oil" → delete-expense (0.4815)
- `47` delete-trip — "Lahore wali trip hatao" → trip-search (0.7165)
- `49` unknown — "Train kr skta ho khud ko?" → expense (0.6358)
- `50` unknown — "Kea?" → driver (0.4769)
- `51` unknown — "kuch ajeeb sawal xyz" → expense (0.4139)
- `55` summary — "saving kitni?" (after a bill) → trip-count (0.5016)
- `58` trip-count — "How many trips are there?" → trip-search (0.4199)

Two structural findings: (1) the English-only model does not understand Roman
Urdu at all — `kasa ho` → expense, `Kea?` → driver, all three out-of-scope
messages forced into random intents; (2) cosine similarity has no "I don't
know" — every message is forced into the nearest intent, so out-of-scope
questions can never be answered plainly, while the baseline's explicit unknown
path gets all three right. Top similarities on failures are mostly 0.41–0.77,
i.e. the model is guessing, not confident.

## Install / run incidents (exact errors, no guessing)

1. First joint install `npm i -D node-nlp @huggingface/transformers` FAILED
   twice with the same error, in `onnxruntime-node`'s postinstall script:
   `npm error command sh -c node ./script/install` +
   `Error: socket hang up` (`ECONNRESET`, `node:_http_client:798`) — the
   script's binary download is reset by the egress path. npm rolled back both
   times; `package.json` was untouched. This is the install pitfall the report
   §3.1 already flagged for `onnxruntime-node`.
2. `node-nlp` installed alone with no problem: **5.0.0-alpha.5** (93 packages,
   ~1 min).
3. `@huggingface/transformers` installed with `--ignore-scripts` (skips the
   broken `onnxruntime-node` postinstall): **4.3.2**. The bundled
   `onnxruntime-node` 1.30.0 binary worked without the postinstall step —
   MiniLM loaded and ran, so the skipped script did not block Node inference.
   (One `--ignore-scripts` attempt was interrupted mid-extraction and left
   partial dirs; they were deleted and the install re-run cleanly.)
4. `/tmp` was 100% full (512 MB tmpfs) during the run; my own 244 MB of
   scratch was removed, leaving it at 53%. Not a benchmark result, but it
   blocked one inspection step.
5. MiniLM first run failed on a runner bug, not the model:
   `Error: Unsupported device: "wasm". Should be one of: cuda, webgpu, cpu.`
   (transformers v4 in Node has no `wasm` device.) Fixed the runner to
   `device: "cpu"` (onnxruntime-node — the same single-threaded CPU path the
   browser WASM build would take) and re-ran; the numbers above are from the
   fixed run. Model download (~23 MB, `Xenova/all-MiniLM-L6-v2` q8) came from
   the Hugging Face Hub and is cached in `~/.cache/huggingface`.
6. Baseline latency (12.5 ms avg) is HIGHER than NLP.js predict (3.2 ms) on
   this VM — the scorer scans all 206 places through `findPlaceInMessage` on
   many messages. Both are instant in human terms; the baseline's cost is not
   a reason to switch.

## Limitations (read before reusing these numbers)

- The eval set was built from the app's own language (`assistant.ts` keywords
  + chips), so it is home turf for the baseline — 94.8% flatters it. The
  discriminating slice is the 8 hard cases, and even there the baseline
  (62.5%) beat both challengers (50%, 37.5%). A fresh set of genuinely unseen
  user phrasings could move all three numbers, but it cannot rescue the
  verdict: neither challenger beat the baseline on ANY slice.
- 58 messages is small; the gap baseline→NLP.js is 7 messages, baseline→MiniLM
  is 13. The direction is consistent across overall / Roman Urdu / hard slices.
- Phone latency was NOT measured (Node on this VM only). MiniLM's 8.6 ms/query
  here will be slower on the Honor X6d (report: 13–15 s phone-emulation load);
  its 19 s first load here included the one-time download — cached load was
  not measured.
- NLP.js was trained on only 6 examples per intent. More examples (or the
  user's own teach-mode corrections) could lift it — but that is the teach-mode
  mechanism itself, not a reason to ship a classifier that today scores below
  the keyword scorer.

## What should happen next (recommendation, not built)

1. Ship nothing new. No model met the pass bar.
2. Fix the three baseline bugs this benchmark re-proved: (a) `fuzzyWord` length
   guard contradicts the edit allowance (`Sumry` vs `summary`); (b) `bacha` ~
   `bachat` false positive sending driver-owed questions to summary;
   (c) no negation handling (`nahi` ignored).
3. Teach mode as stored Q&A pairs on top of the existing fuzzy matcher —
   that is the report §4 fallback, and this benchmark is the evidence for it.
4. If a multilingual model is ever re-tested, it needs its own benchmark round
   (the report's fallback path), not an assumption that it will do better —
   MiniLM's English-only failure here is the caution.

## Files

- `eval-set.json` — 58 eval messages (written before any run)
- `mock-data.json` — fixed mock trips/settlements/expenses/settings
- `training-examples.json` — 204 training utterances, 6 × 34 intents
  (note: the file's own notes field says "198" — that was a miscount; the
  real count is 204, verified by `check-overlap.mjs`)
- `check-overlap.mjs` — overlap verifier (0 exact overlaps)
- `run-baseline.mjs`, `run-nlp.mjs`, `run-minilm.mjs` — the three runners
- `aggregate.mjs` — computed the table above from the result files
- `baseline-results.json`, `nlp-results.json`, `minilm-results.json` —
  raw per-message results
- `results.json` — machine-readable aggregate (candidates + per-message table)
- `.assistant-bundle.mjs` — generated esbuild bundle of `src/lib/assistant.ts`
  (build artifact for the baseline runner only; `src/` was NOT edited)

**Re-running the benchmark:** the bench-only devDeps were uninstalled
after the verdict (the `onnxruntime-node` postinstall breaks a fresh
`npm install` of this repo) — reinstall with
`npm i -D node-nlp && npm i -D @huggingface/transformers --ignore-scripts`,
then `node scripts/bench/run-baseline.mjs`, `run-nlp.mjs`, `run-minilm.mjs`,
`aggregate.mjs` in that order. Do NOT commit `model.nlp` (binary
byproduct of the NLP.js runner, regenerable).
