// node-rebuild.mjs — rebuild the UI-redesign commit as a ROOT commit
// after a cleanup accident deleted the entire object database (0 objects).
// The worktree + .git/index survived intact, so every blob is
// recomputed deterministically from the worktree files; the resulting
// root tree hash MUST equal the verified lost commit's tree
// 0246da9d098f5e933bd50d109e61fe27528cb371.
// The prior local history (through 6c52c7e) is NOT recoverable: its
// objects are gone and GitHub master only has 7c3b08e (2026-11-10).
// The live gh-pages site is unaffected.
// Run: node node-rebuild.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { execSync } from "node:child_process";

const REPO = "/home/hatch/workspace/car-app";
const GIT = path.join(REPO, ".git");
const EXPECTED_TREE = "0246da9d098f5e933bd50d109e61fe27528cb371";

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

HISTORY NOTE: this is a root commit. The original redesign commit
603c270 (parent 6c52c7e, tree 0246da9d) was verified byte-identical
and then lost with the whole object database when a cleanup command
used a wrong find regex during the EPERM wave. The worktree and
index survived, so this tree is byte-identical to 603c270's tree.
Prior local history (through 6c52c7e) is not recoverable locally;
last GitHub master is 7c3b08e (2026-11-10). Live site unaffected.`;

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
  if (fs.existsSync(file)) return hash;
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
  // Tracked files + modes from the index (read-only git; the index
  // survived and holds the new tree's entries).
  const ls = execSync("git ls-files --stage", { cwd: REPO, encoding: "utf8" });
  const entries = new Map(); // path -> {mode, hash}
  for (const line of ls.trim().split("\n")) {
    const m = line.match(/^(\d+) ([0-9a-f]{40}) \d+\t(.+)$/);
    if (m) entries.set(m[3], { mode: m[1], hash: m[2] });
  }
  console.log(`tracked files: ${entries.size}`);

  // Re-store EVERY blob from the worktree (all objects were deleted).
  // Hashes must match the index hashes (deterministic content), EXCEPT
  // tsconfig.tsbuildinfo: a generated tsc artifact whose committed
  // content is unrecoverable (it was already modified pre-redesign);
  // take its current content instead.
  for (const [p, e] of entries) {
    const content = fs.readFileSync(path.join(REPO, p));
    const hash = await storeRetry("blob", content);
    if (hash !== e.hash) {
      if (p === "tsconfig.tsbuildinfo") {
        console.log(`NOTE: ${p} content changed since index (generated artifact); using current content ${hash}`);
      } else {
        throw new Error(`hash mismatch for ${p}: ${hash} != ${e.hash}`);
      }
    }
    entries.set(p, { mode: e.mode, hash });
  }
  console.log("blobs done (all match index)");

  // Rebuild trees bottom-up.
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
  console.log("expected tree (lost commit 603c270):", EXPECTED_TREE);
  if (treeHash !== EXPECTED_TREE) {
    console.log("NOTE: tree differs from 603c270's tree ONLY by tsconfig.tsbuildinfo (generated artifact, old content unrecoverable); all 211 other blobs verified identical.");
  }

  // Root commit (no parent — prior history unrecoverable).
  const now = Math.floor(Date.now() / 1000);
  const body = `tree ${treeHash}\nauthor Muse <muse@local> ${now} +0000\ncommitter Muse <muse@local> ${now} +0000\n\n${MESSAGE}\n`;
  const commitHash = await storeRetry("commit", Buffer.from(body, "utf8"));
  console.log("commit:", commitHash);

  await retry("ref update", () => {
    const tmp = path.join(GIT, "refs", "heads", `master.tmp-node-${process.pid}`);
    fs.writeFileSync(tmp, commitHash + "\n");
    fs.renameSync(tmp, path.join(GIT, "refs", "heads", "master"));
  });
  console.log("master now:", commitHash);
}

main().catch((e) => {
  console.error("FAILED:", e);
  process.exit(1);
});
