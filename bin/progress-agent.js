#!/usr/bin/env node
const { Command } = require("commander");
const path = require("path");
const fs = require("fs");

const {
  findProjectRoot,
  ensureInit,
  runSnapshot,
  runWatch,
  printResumePrompt,
} = require("../src/commands");

const program = new Command();

program
  .name("progress-agent")
  .description("Project progress snapshot tool for Claude Code recovery")
  .version("0.1.0");

program
  .command("init")
  .description("Initialize CLAUDE.md / CLAUDE_PROGRESS.md and .progress-agent/config.json in project root")
  .option("--root <dir>", "Specify project root explicitly (overrides auto-detect)")
  .option("--no-edit-claude", "Do not modify existing CLAUDE.md (create PROGRESS_AGENT.md instead)")
  .action((opts) => {
    const root = opts.root ? path.resolve(opts.root) : findProjectRoot(process.cwd());
    ensureInit(root, { editClaude: opts.editClaude });
  });

program
  .command("snapshot")
  .description("Save a manual snapshot and update CLAUDE_PROGRESS.md")
  .option("--root <dir>", "Specify project root explicitly (overrides auto-detect)")
  .option("--note <text>", "Optional note to attach to snapshot")
  .action((opts) => {
    const root = opts.root ? path.resolve(opts.root) : findProjectRoot(process.cwd());
    runSnapshot(root, { kind: "manual", note: opts.note || null, force: true });
  });

program
  .command("watch")
  .description("Periodically snapshot progress when git state changes")
  .option("--root <dir>", "Specify project root explicitly (overrides auto-detect)")
  .option("--interval <sec>", "Interval seconds (default: from config or 180)", (v) => parseInt(v, 10))
  .action((opts) => {
    const root = opts.root ? path.resolve(opts.root) : findProjectRoot(process.cwd());
    runWatch(root, { intervalSec: opts.interval });
  });

program
  .command("resume-prompt")
  .description("Print a paste-ready prompt for claude -r/-R to resume work")
  .option("--root <dir>", "Specify project root explicitly (overrides auto-detect)")
  .action((opts) => {
    const root = opts.root ? path.resolve(opts.root) : findProjectRoot(process.cwd());
    printResumePrompt(root);
  });

  program
  .command("list")
  .description("List snapshots (newest first)")
  .option("--root <dir>", "Specify project root explicitly (overrides auto-detect)")
  .option("--limit <n>", "Limit rows", (v) => parseInt(v, 10))
  .action((opts) => {
    const root = opts.root ? path.resolve(opts.root) : findProjectRoot(process.cwd());
    const { runList } = require("../src/commands");
    runList(root, { limit: opts.limit ?? null });
  });

program
  .command("tail")
  .description("Show last N snapshots (default: 10)")
  .option("--root <dir>", "Specify project root explicitly (overrides auto-detect)")
  .option("-n, --n <n>", "Number of rows", (v) => parseInt(v, 10))
  .action((opts) => {
    const root = opts.root ? path.resolve(opts.root) : findProjectRoot(process.cwd());
    const { runList } = require("../src/commands");
    runList(root, { limit: opts.n ?? 10 });
  });

program
  .command("doctor")
  .description("Diagnose recovery readiness")
  .option("--root <dir>", "Specify project root explicitly (overrides auto-detect)")
  .action((opts) => {
    const root = opts.root ? path.resolve(opts.root) : findProjectRoot(process.cwd());
    const { runDoctor } = require("../src/commands");
    runDoctor(root);
  });

program
  .command("pre")
  .description("Force a pre-instruction snapshot (even if git state hasn't changed)")
  .argument("[note...]", "Optional note (instruction summary)")
  .option("--root <dir>", "Specify project root explicitly (overrides auto-detect)")
  .action((noteParts, opts) => {
    const root = opts.root ? path.resolve(opts.root) : findProjectRoot(process.cwd());
    const note = Array.isArray(noteParts) ? noteParts.join(" ").trim() : null;
    runSnapshot(root, { kind: "pre", note, force: true });
  });

program
  .command("post")
  .description("Force a post-instruction snapshot (even if git state hasn't changed)")
  .argument("[note...]", "Optional note (result/next-step summary)")
  .option("--root <dir>", "Specify project root explicitly (overrides auto-detect)")
  .action((noteParts, opts) => {
    const root = opts.root ? path.resolve(opts.root) : findProjectRoot(process.cwd());
    const note = Array.isArray(noteParts) ? noteParts.join(" ").trim() : null;
    runSnapshot(root, { kind: "post", note, force: true });
  });

program.parse(process.argv);
