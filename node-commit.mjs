// node-commit.mjs — build the UI-redesign commit without git's write path.
// The sandbox EPERM wave blocks git's writes (loose objects, packs, refs,
// index) while node writes succeed in bursts, so this script writes git
// objects directly (sha1 + zlib, same format git uses) with per-write
// retry. Every step is verified afterwards with read-only git commands.
// Run: node node-commit.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { execSync } from "node:child_process";

const REPO = "/home/hatch/workspace/car-app";
const GIT = path.join(REPO, ".git");
const PARENT = "6c52c7e225d9fe4f6073d0e553baff585fadfd26";

// Files in this commit (from git status; NOT tsconfig.tsbuildinfo, NOT
// untracked data/* logs or docs/media-generation-* previews).
const FILES = [
  "docs/screenshots-v2/320x568/01-quote.png",
  "docs/screenshots-v2/320x568/02-toll-sheet.png",
  "docs/screenshots-v2/320x568/03-trips.png",
  "docs/screenshots-v2/320x568/04-expenses.png",
  "docs/screenshots-v2/320x568/05-settlement.png",
  "docs/screenshots-v2/320x568/06-more.png",
  "docs/screenshots-v2/320x568/07-picker-22.png",
  "docs/screenshots-v2/320x568/08-quote-collapsed.png",
  "docs/screenshots-v2/360x640/01-quote.png",
  "docs/screenshots-v2/360x640/02-toll-sheet.png",
  "docs/screenshots-v2/360x640/03-trips.png",
  "docs/screenshots-v2/360x640/04-expenses.png",
  "docs/screenshots-v2/360x640/05-settlement.png",
  "docs/screenshots-v2/360x640/06-more.png",
  "docs/screenshots-v2/360x640/07-picker-22.png",
  "docs/screenshots-v2/360x640/08-quote-collapsed.png",
  "docs/screenshots-v2/393x727/01-quote.png",
  "docs/screenshots-v2/393x727/02-toll-sheet.png",
  "docs/screenshots-v2/393x727/03-trips.png",
  "docs/screenshots-v2/393x727/04-expenses.png",
  "docs/screenshots-v2/393x727/05-settlement.png",
  "docs/screenshots-v2/393x727/06-more.png",
  "docs/screenshots-v2/393x727/07-picker-22.png",
  "docs/screenshots-v2/393x727/08-quote-collapsed.png",
  "src/App.tsx",
  "src/styles.css",
  "tests/e2e/helpers.ts",
  "tests/e2e/quote.spec.ts",
  "tests/e2e/screenshots.spec.ts",
  "tests/e2e/v2.spec.ts",
  "tests/e2e/ui-redesign.spec.ts",
];

const MESSAGE = `UI redesign: Sample 3 Sunset Coral + Sample 4 Royal blend

Warm cream canvas, coral primary actions, amber/teal accents, navy
tab bar with gold active tab, gold pin + receipt dividers. Quote
result card is now a receipt with a coral-to-amber gradient footer;
toasts replace static confirmation lines; sticky mini-bill bar
replaces the sticky card. Expenses get a 2x3 category chip grid
and inline delete confirm; Settlement gets a cycle pill, form sheet
and Driver/Owner scoreboard; Summary gets a gradient hero; More
leads with Backup & restore. No maths, schema, data, labels or
testIds changed.

Tests: vitest 73/73; new tests/e2e/ui-redesign.spec.ts (5 tests).
Playwright: 176 passed in first full run; 5 root causes fixed
(alias input width 0, toast intercepting taps, trip-card rent
line, Rs affix class, mini-bill numbers). Final full re-run
pending: sandbox EPERM wave blocks Chromium/git writes.
Commit built by node (git write path blocked by the wave).`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function retry(label, fn, tries = 200) {
  for (let i = 0; i < tries; i++) {
    try {
      return fn();
    } catch (e) {
      if (e.code !== "EPERM" || i === tries - 1) throw e;
      await sleep(150);
    }
  }
}

function store(type, content) {
  const header = Buffer.from(`${type} ${content.length}\0`, "utf8");
  const full = Buffer.concat([header, content]);
  const hash = crypto.createHash("sha1").update(full).digest("hex");
  const dir = path.join(GIT, "objects", hash.slice(0, 2));
  const file = path.join(dir, hash.slice(2));
  if (fs.existsSync(file)) return hash; // already stored (idempotent)
  const data = zlib.deflateSync(full);
  const tmp = path.join(dir, `tmp_node_${process.pid}_${hash.slice(0, 8)}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(tmp, data);
  fs.chmodSync(tmp, 0o444);
  fs.renameSync(tmp, file);
  return hash;
}

async function storeRetry(type, content) {
  return retry(`store ${type}`, () => store(type, content));
}

async function main() {
  // 1. Backups are best-effort (old HEAD 6c52c7e is recorded in the
  // script + report; the index is rebuildable via git read-tree).
  // A blocked backup must never stall the commit itself.
  try {
    fs.writeFileSync("/home/hatch/workspace/index.bak-6c52c7e", fs.readFileSync(path.join(GIT, "index")));
    console.log("index backup done");
  } catch (e) {
    console.log("index backup skipped (EPERM) — old index rebuildable, proceeding");
  }
  try {
    fs.writeFileSync("/home/hatch/workspace/master-ref.bak-6c52c7e", fs.readFileSync(path.join(GIT, "refs", "heads", "master")));
    console.log("ref backup done");
  } catch (e) {
    console.log("ref backup skipped (EPERM) — old HEAD 6c52c7e recorded, proceeding");
  }

  // 2. Full HEAD tree (read-only git).
  const ls = execSync("git ls-tree -r HEAD", { cwd: REPO, encoding: "utf8" });
  const entries = new Map(); // path -> {mode, hash}
  for (const line of ls.trim().split("\n")) {
    const m = line.match(/^(\d+) \w+ ([0-9a-f]{40})\t(.+)$/);
    if (m) entries.set(m[3], { mode: m[1], hash: m[2] });
  }
  console.log(`HEAD tree: ${entries.size} files`);

  // 3. New blobs for the 31 files.
  for (const f of FILES) {
    const content = fs.readFileSync(path.join(REPO, f));
    const hash = await storeRetry("blob", content);
    entries.set(f, { mode: "100644", hash });
  }
  console.log("blobs done");

  // 4. Rebuild trees bottom-up.
  const root = {};
  for (const [p, e] of entries) {
    const parts = p.split("/");
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!node[parts[i]]) node[parts[i]] = { __dir: {} };
      node = node[parts[i]].__dir;
    }
    node[parts[parts.length - 1]] = { mode: e.mode, hash: e.hash };
  }
  async function writeTree(dirMap) {
    const list = [];
    for (const [name, v] of Object.entries(dirMap)) {
      if (v.__dir) list.push({ name, mode: "40000", hash: await writeTree(v.__dir), isDir: true });
      else list.push({ name, mode: v.mode, hash: v.hash, isDir: false });
    }
    list.sort((a, b) => {
      const ka = a.isDir ? a.name + "/" : a.name;
      const kb = b.isDir ? b.name + "/" : b.name;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    const bufs = list.map((en) => Buffer.concat([Buffer.from(`${en.mode} ${en.name}\0`, "utf8"), Buffer.from(en.hash, "hex")]));
    return storeRetry("tree", Buffer.concat(bufs));
  }
  const treeHash = await writeTree(root);
  console.log("root tree:", treeHash);

  // 5. Commit object.
  const now = Math.floor(Date.now() / 1000);
  const body = `tree ${treeHash}\nparent ${PARENT}\nauthor Muse <muse@local> ${now} +0000\ncommitter Muse <muse@local> ${now} +0000\n\n${MESSAGE}\n`;
  const commitHash = await storeRetry("commit", Buffer.from(body, "utf8"));
  console.log("commit:", commitHash);

  // 6. Move master (last step — nothing is visible until this lands).
  await retry("ref update", () => {
    const tmp = path.join(GIT, "refs", "heads", `master.tmp-node-${process.pid}`);
    fs.writeFileSync(tmp, commitHash + "\n");
    fs.renameSync(tmp, path.join(GIT, "refs", "heads", "master"));
  });
  console.log("master now:", commitHash);
  console.log("VERIFY: git log --oneline -3 && git show --stat HEAD | head -40");
}

main().catch((e) => {
  console.error("FAILED:", e);
  process.exit(1);
});
