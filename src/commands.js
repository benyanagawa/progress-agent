const path = require("path");
const fs = require("fs");
const { execSync } = require("child_process");
const crypto = require("crypto");

const {
  ensureDir,
  readJsonSafe,
  writeJsonPretty,
  nowJstString,
  fileExists,
  tsForFilename,
  safeWriteFile,
} = require("./utils");
const {
  renderClaudeMdSection,
  renderClaudeMdNew,
  renderProgressTemplate,
  renderProgressFromGit,
  renderResumePrompt,
} = require("./templates");

function findProjectRoot(startDir) {
  // Walk upward until we find a marker, else fallback to startDir
  let dir = path.resolve(startDir);
  const markers = [".git", "package.json", "pyproject.toml", "go.mod", "composer.json"];
  while (true) {
    for (const m of markers) {
      if (fs.existsSync(path.join(dir, m))) return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(startDir);
    dir = parent;
  }
}

function git(cmd, cwd) {
  return execSync(cmd, { cwd, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" }).trimEnd();
}

function ensureInit(root, { editClaude = true } = {}) {
  // Ensure it's a git repo (best-effort)
  try {
    git("git rev-parse --is-inside-work-tree", root);
  } catch {
    console.warn("⚠️ Not a git repo (or git not available). Some commands may not work as expected.");
  }

  const agentDir = path.join(root, ".progress-agent");
  ensureDir(agentDir);

  const cfgPath = path.join(agentDir, "config.json");
  const existingCfg = readJsonSafe(cfgPath);

  const projectName = path.basename(root);
  const cfg = {
    project: {
      name: existingCfg?.project?.name || projectName,
      root,
    },
    policy: {
      watchIntervalSec: existingCfg?.policy?.watchIntervalSec ?? 180,
      editClaudeMd: existingCfg?.policy?.editClaudeMd ?? (editClaude ? "merge" : "none"),
      retention: {
        maxSnapshots: existingCfg?.policy?.retention?.maxSnapshots ?? 300,
      },
    },
    runtime: {
      lastSnapshotAt: existingCfg?.runtime?.lastSnapshotAt ?? null,
      lastStateHash: existingCfg?.runtime?.lastStateHash ?? null
    },
  };

  writeJsonPretty(cfgPath, cfg);

  // CLAUDE_PROGRESS.md
  const progressPath = path.join(root, "CLAUDE_PROGRESS.md");
  if (!fileExists(progressPath)) {
    fs.writeFileSync(progressPath, renderProgressTemplate(nowJstString()), "utf8");
    console.log("✅ created CLAUDE_PROGRESS.md");
  } else {
    console.log("ℹ️ CLAUDE_PROGRESS.md exists (kept)");
  }

  // CLAUDE.md or PROGRESS_AGENT.md
  const claudePath = path.join(root, "CLAUDE.md");
  const paPath = path.join(root, "PROGRESS_AGENT.md");

  if (!editClaude) {
    // Don't touch CLAUDE.md, create PROGRESS_AGENT.md instead
    if (!fileExists(paPath)) {
      fs.writeFileSync(paPath, renderClaudeMdSection(), "utf8");
      console.log("✅ created PROGRESS_AGENT.md (CLAUDE.md left untouched)");
    } else {
      console.log("ℹ️ PROGRESS_AGENT.md exists (kept)");
    }
  } else {
    if (!fileExists(claudePath)) {
      fs.writeFileSync(claudePath, renderClaudeMdNew(), "utf8");
      console.log("✅ created CLAUDE.md");
    } else {
      // Safe merge: append a section if not present
      const text = fs.readFileSync(claudePath, "utf8");
      const marker = "## progress-agent";
      if (text.includes(marker)) {
        console.log("ℹ️ CLAUDE.md already has progress-agent section (kept)");
      } else {
        fs.writeFileSync(claudePath, text.trimEnd() + "\n\n" + renderClaudeMdSection(), "utf8");
        console.log("✅ updated CLAUDE.md (appended progress-agent section)");
      }
    }
  }

  console.log("✅ initialized .progress-agent/config.json");
  console.log("Next: run `progress-agent snapshot` or `progress-agent watch` in this repo.");
}

function computeStateHash(root) {
  let status = "";
  let diff = "";
  try { status = git("git status --porcelain", root); } catch { status = ""; }
  try { diff = git("git diff", root); } catch { diff = ""; }
  const h = crypto.createHash("sha256");
  h.update(status);
  h.update("\n---\n");
  // hash diff but don’t need full content persisted in config; hashing is fine
  h.update(diff);
  return h.digest("hex");
}

function getGitState(root) {
  let branch = "(unknown)";
  try { branch = git("git rev-parse --abbrev-ref HEAD", root); } catch {}

  let head = "";
  try { head = git("git rev-parse --short HEAD", root); } catch { head = ""; }

  let status = "";
  try { status = git("git status --porcelain", root); } catch { status = ""; }

  let diffNames = "";
  try { diffNames = git("git diff --name-status", root); } catch { diffNames = ""; }

  // patchは巨大になりがちなのでサイズ制限（必要なときだけでOK）
  let diffPatch = "";
  try {
    diffPatch = git("git diff --patch", root);
    const LIMIT = 40_000; // 40KB
    if (diffPatch.length > LIMIT) diffPatch = diffPatch.slice(0, LIMIT) + "\n... (truncated)\n";
  } catch { diffPatch = ""; }

  return { branch, head, status, diffNames, diffPatch };
}

function writeSnapshot(root, cfg, kind, note) {
  const snapsDir = path.join(root, ".progress-agent", "snapshots");
  ensureDir(snapsDir);

  const ts = tsForFilename();
  const tsJst = nowJstString();
  const file = `${kind}_${ts}.json`;
  const filePath = path.join(snapsDir, file);

  const gitState = getGitState(root);

  const payload = {
    schema: 1,
    kind, // pre | tick | post | manual
    timestamp_iso: new Date().toISOString(),
    timestamp_jst: tsJst,
    project: cfg.project,
    note: note || null,
    git: gitState,
  };

  safeWriteFile(filePath, JSON.stringify(payload, null, 2) + "\n");

  return { file, tsJst, kind };
}

function cleanupSnapshots(root, cfg) {
  const max = cfg?.policy?.retention?.maxSnapshots ?? 300;
  const snapsDir = path.join(root, ".progress-agent", "snapshots");
  if (!fs.existsSync(snapsDir)) return;

  const files = fs.readdirSync(snapsDir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const p = path.join(snapsDir, f);
      const st = fs.statSync(p);
      return { f, p, mtimeMs: st.mtimeMs };
    })
    // 新しい順
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  if (files.length <= max) return;

  const toDelete = files.slice(max); // 古いもの
  for (const x of toDelete) {
    try { fs.unlinkSync(x.p); } catch {}
  }
}

function runSnapshot(root, { kind = "manual", note = null, force = true } = {}) {
  const agentDir = path.join(root, ".progress-agent");
  const cfgPath = path.join(agentDir, "config.json");
  const cfg = readJsonSafe(cfgPath);
  if (!cfg) {
    console.error("❌ Not initialized. Run `progress-agent init` first.");
    process.exit(1);
  }

  const progressPath = path.join(root, "CLAUDE_PROGRESS.md");
  if (!fileExists(progressPath)) {
    console.error("❌ CLAUDE_PROGRESS.md not found. Run `progress-agent init` first.");
    process.exit(1);
  }

  const stateHash = computeStateHash(root);
  const prevHash = cfg.runtime?.lastStateHash ?? null;

  // tick は「差分変化がある時だけ」にしたいが、pre/post/manual は常に残したい
  if (!force && prevHash && stateHash === prevHash) {
    return { wrote: false, reason: "no-change" };
  }

  // ① snapshot を履歴として保存
  const meta = writeSnapshot(root, cfg, kind, note);

  // ② progress を最新まとめとして更新
  const rendered = renderProgressFromGit(root, cfg.project.name, { meta, note });
  fs.writeFileSync(progressPath, rendered, "utf8");

  // ③ runtime 更新
  cfg.runtime.lastSnapshotAt = new Date().toISOString();
  cfg.runtime.lastStateHash = stateHash;
  cfg.runtime.lastSnapshotFile = meta.file;
  writeJsonPretty(cfgPath, cfg);

  console.log(`✅ snapshot saved (${kind}) -> ${meta.file}`);
  return { wrote: true, file: meta.file };
}

function loadSnapshots(root) {
  const snapsDir = path.join(root, ".progress-agent", "snapshots");
  if (!fs.existsSync(snapsDir)) return [];

  const files = fs.readdirSync(snapsDir).filter((f) => f.endsWith(".json"));
  const items = [];

  for (const f of files) {
    const p = path.join(snapsDir, f);
    try {
      const raw = fs.readFileSync(p, "utf8");
      const j = JSON.parse(raw);
      items.push({
        file: f,
        path: p,
        timestamp_jst: j.timestamp_jst || "",
        timestamp_iso: j.timestamp_iso || "",
        kind: j.kind || "",
        note: j.note || "",
        branch: j.git?.branch || "",
        head: j.git?.head || "",
      });
    } catch {
      // 壊れたjsonはスキップ
    }
  }

  // timestamp_iso があればそれでソート、なければファイルmtime
  items.sort((a, b) => (b.timestamp_iso || "").localeCompare(a.timestamp_iso || ""));
  return items;
}

function printSnapshotTable(items, limit = null) {
  const arr = limit ? items.slice(0, limit) : items;

  if (arr.length === 0) {
    console.log("(no snapshots)");
    return;
  }

  // 見やすさ重視で固定幅気味に出す（zshで崩れにくい）
  for (const x of arr) {
    const note = (x.note || "").replace(/\s+/g, " ").slice(0, 80);
    console.log(
      `${x.timestamp_jst.padEnd(20)} | ${String(x.kind).padEnd(6)} | ${x.branch.padEnd(25)} | ${String(x.head).padEnd(8)} | ${note.padEnd(82)} | ${x.file}`
    );
  }
}

function runList(root, { limit = null } = {}) {
  const agentDir = path.join(root, ".progress-agent");
  const cfgPath = path.join(agentDir, "config.json");
  const cfg = readJsonSafe(cfgPath);
  if (!cfg) {
    console.error("❌ Not initialized. Run `progress-agent init` first.");
    process.exit(1);
  }

  const items = loadSnapshots(root);
  printSnapshotTable(items, limit);
}

function runDoctor(root) {
  const agentDir = path.join(root, ".progress-agent");
  const cfgPath = path.join(agentDir, "config.json");
  const cfg = readJsonSafe(cfgPath);
  if (!cfg) {
    console.error("❌ Not initialized. Run `progress-agent init` first.");
    process.exit(1);
  }

  let branch = "(unknown)";
  try { branch = git("git rev-parse --abbrev-ref HEAD", root); } catch {}

  let status = "";
  try { status = git("git status --porcelain", root); } catch {}

  const items = loadSnapshots(root);
  const last = items[0] || null;

  const max = cfg?.policy?.retention?.maxSnapshots ?? 300;
  const count = items.length;

  // watch が動いてそうか推定：lastSnapshotAt が interval * 2 以内なら "likely"
  const interval = cfg?.policy?.watchIntervalSec ?? 180;
  let watchLikely = "unknown";
  if (cfg.runtime?.lastSnapshotAt) {
    const lastAt = new Date(cfg.runtime.lastSnapshotAt).getTime();
    const now = Date.now();
    const deltaSec = Math.round((now - lastAt) / 1000);
    watchLikely = deltaSec <= interval * 2 ? `likely (last ${deltaSec}s ago)` : `unlikely (last ${deltaSec}s ago)`;
  }

  console.log("=== progress-agent doctor ===");
  console.log(`[project]  name=${cfg.project?.name}  root=${cfg.project?.root}`);
  console.log(`[branch]   ${branch}`);
  console.log(`[progress] ${fileExists(path.join(root, "CLAUDE_PROGRESS.md")) ? "CLAUDE_PROGRESS.md OK" : "CLAUDE_PROGRESS.md MISSING"}`);
  console.log(`[claude]   ${fileExists(path.join(root, "CLAUDE.md")) ? "CLAUDE.md OK" : (fileExists(path.join(root, "PROGRESS_AGENT.md")) ? "PROGRESS_AGENT.md OK (CLAUDE.md untouched)" : "CLAUDE.md MISSING")}`);
  console.log("");

  console.log(`[snapshots] count=${count}  max=${max}`);
  if (count > max) console.log("⚠️ snapshots exceed max (cleanup should run on next snapshot).");
  if (last) {
    console.log(`[last snapshot] ${last.timestamp_jst}  kind=${last.kind}  branch=${last.branch}  head=${last.head}  file=${last.file}`);
    if (last.note) console.log(`[last note] ${String(last.note).replace(/\s+/g, " ").slice(0, 200)}`);
  } else {
    console.log("[last snapshot] (none) → run `progress-agent snapshot`");
  }
  console.log("");

  console.log(`[git status] ${status ? "DIRTY" : "clean"}`);
  if (status) {
    const lines = status.split("\n").slice(0, 20);
    for (const l of lines) console.log(`  ${l}`);
    if (status.split("\n").length > 20) console.log("  ... (truncated)");
  }
  console.log("");

  console.log(`[watch] interval=${interval}s  activity=${watchLikely}`);
  console.log("Tips:");
  console.log("- For high recovery: `progress-agent watch --interval 30` while working");
  console.log("- Before/after a Claude instruction: `progress-agent pre/post \"note...\"`");
}

function runWatch(root, { intervalSec } = {}) {
  const agentDir = path.join(root, ".progress-agent");
  const cfgPath = path.join(agentDir, "config.json");
  const cfg = readJsonSafe(cfgPath);
  if (!cfg) {
    console.error("❌ Not initialized. Run `progress-agent init` first.");
    process.exit(1);
  }

  const sec = intervalSec ?? cfg.policy.watchIntervalSec ?? 180;
  console.log(`👀 watch started (every ${sec}s). Ctrl+C to stop.`);

  // initial tick
  tick(root, cfgPath);

  setInterval(() => tick(root, cfgPath), sec * 1000);
}

function tick(root, cfgPath) {
  const cfg = readJsonSafe(cfgPath);
  const newHash = computeStateHash(root);
  const oldHash = cfg?.runtime?.lastStateHash ?? null;

  if (newHash !== oldHash) {
    runSnapshot(root, { kind: "tick", force: true });
    cleanupSnapshots(root, cfg);
  }
}

function printResumePrompt(root) {
  const agentDir = path.join(root, ".progress-agent");
  const cfgPath = path.join(agentDir, "config.json");
  const cfg = readJsonSafe(cfgPath);
  if (!cfg) {
    console.error("❌ Not initialized. Run `progress-agent init` first.");
    process.exit(1);
  }

  const progressPath = path.join(root, "CLAUDE_PROGRESS.md");
  const progress = fileExists(progressPath) ? fs.readFileSync(progressPath, "utf8") : "(no CLAUDE_PROGRESS.md)";

  let branch = "";
  try { branch = git("git rev-parse --abbrev-ref HEAD", root); } catch { branch = "(unknown)"; }

  let status = "";
  try { status = git("git status --porcelain", root); } catch { status = ""; }

  // limit diff size for prompt safety
  let diffNames = "";
  try { diffNames = git("git diff --name-status", root); } catch { diffNames = ""; }

  const prompt = renderResumePrompt({
    projectName: cfg.project.name,
    root,
    branch,
    progress,
    status,
    diffNames,
  });

  process.stdout.write(prompt);
}

module.exports = {
  findProjectRoot,
  ensureInit,
  runSnapshot,
  cleanupSnapshots,
  runWatch,
  printResumePrompt,
  runList,
  runDoctor,
};
