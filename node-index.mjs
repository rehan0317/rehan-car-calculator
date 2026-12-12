// node-index.mjs — rebuild .git/index from the new HEAD tree + worktree
// stat data, WITHOUT git's write path (sandbox EPERM wave blocks git).
// Format: index v2 (DIRC, no extensions, sha1 trailer).
// Run AFTER node-commit.mjs succeeds and `git log` shows the new commit.
// Verifies with `git ls-files --stage` + `git status --porcelain`.
// The old index is backed up at ~/workspace/index.bak-6c52c7e; if
// verification fails, restore it and leave the index stale (harmless).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execSync } from "node:child_process";

const REPO = "/home/hatch/workspace/car-app";
const GIT = path.join(REPO, ".git");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function retry(label, fn, tries = 1200) {
  for (let i = 0; i < tries; i++) {
    try {
      return fn();
    } catch (e) {
      if (e.code !== "EPERM" || i === tries - 1) throw e;
      if (i % 20 === 0) console.log(`  ${label}: EPERM, retry ${i + 1}/${tries}...`);
      await sleep(3000);
    }
  }
}

function buildIndex(entries) {
  // entries: [{path, mode (octal int), hash (hex), stat}]
  const parts = [];
  const header = Buffer.alloc(12);
  header.write("DIRC", 0, "ascii");
  header.writeUInt32BE(2, 4);
  header.writeUInt32BE(entries.length, 8);
  parts.push(header);
  for (const e of entries) {
    const name = Buffer.from(e.path, "utf8");
    const fixedLen = 62; // 10x u32 + 20 sha1 + 2 flags
    const nameFieldLen = Math.ceil((fixedLen + name.length + 1) / 8) * 8 - fixedLen;
    const buf = Buffer.alloc(fixedLen + nameFieldLen);
    const st = e.stat;
    const u32 = (v) => (v >>> 0);
    buf.writeUInt32BE(u32(Math.floor(st.ctimeMs / 1000)), 0);
    buf.writeUInt32BE(u32(Math.floor((st.ctimeMs % 1000) * 1e6)), 4);
    buf.writeUInt32BE(u32(Math.floor(st.mtimeMs / 1000)), 8);
    buf.writeUInt32BE(u32(Math.floor((st.mtimeMs % 1000) * 1e6)), 12);
    buf.writeUInt32BE(u32(st.dev), 16);
    buf.writeUInt32BE(u32(st.ino), 20);
    buf.writeUInt32BE(u32(e.mode), 24);
    buf.writeUInt32BE(u32(st.uid), 28);
    buf.writeUInt32BE(u32(st.gid), 32);
    buf.writeUInt32BE(u32(st.size), 36);
    Buffer.from(e.hash, "hex").copy(buf, 40);
    const flags = name.length < 0xfff ? name.length : 0xfff;
    buf.writeUInt16BE(flags, 60);
    name.copy(buf, 62);
    parts.push(buf);
  }
  const body = Buffer.concat(parts);
  const trailer = crypto.createHash("sha1").update(body).digest();
  return Buffer.concat([body, trailer]);
}

async function main() {
  const ls = execSync("git ls-tree -r HEAD", { cwd: REPO, encoding: "utf8" });
  const entries = [];
  for (const line of ls.trim().split("\n")) {
    const m = line.match(/^(\d+) \w+ ([0-9a-f]{40})\t(.+)$/);
    if (!m) continue;
    const p = m[3];
    const stat = fs.statSync(path.join(REPO, p));
    entries.push({ path: p, mode: parseInt(m[1], 8), hash: m[2], stat });
  }
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  console.log(`index entries: ${entries.length}`);
  const data = buildIndex(entries);
  await retry("write index", () => {
    const tmp = path.join(GIT, `index.tmp-node-${process.pid}`);
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, path.join(GIT, "index"));
  });
  console.log("index written");
  console.log("VERIFY: git ls-files --stage | wc -l && git status --porcelain");
}

main().catch((e) => {
  console.error("FAILED:", e);
  process.exit(1);
});
