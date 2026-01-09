# progress-agent (aka Rosemary 🌿)

A lightweight CLI tool to **persist project context and progress** for Claude Code users.  
It is designed to **recover smoothly from crashes, timeouts, and next-day restarts** by
recording git state, intent, and recovery hints inside your repository.

> Think of it as *“memory and recovery insurance”* for AI-assisted development.

---

## ✨ Purpose / 目的

### English

When using Claude Code, you may encounter situations like:

- Claude crashes or times out mid-task
- You reopen the project the next day and forget what you were doing
- Git has changes, but the conversation context is gone
- `claude -r` session exists, but it’s not enough to understand the current state

**progress-agent** fills this gap by:

- Persisting **what changed** (git diff / status)
- Recording **intent and results** (before/after instructions)
- Providing a **paste-ready resume prompt** for Claude
- Keeping a **clean, always-up-to-date progress summary**

---

### 日本語

Claude Code を使っていると、次のような問題が起こりがちです。

- 作業途中でクラッシュ・タイムアウトする
- 翌日に再開すると「何をしていたか」思い出せない
- git の差分はあるが、会話の文脈がない
- `claude -r` はあるが、現状把握には足りない

**progress-agent** はこれらを解決するために、

- **差分の事実（git）**
- **作業の意図と結果（note）**
- **Claude 再開用プロンプト**
- **常に最新の進捗まとめ**

を **リポジトリ内に永続化**します。

---

## 🚀 Installation / インストール

### npm（推奨）

```bash
npm install -g progress-agent
# または（プロジェクトローカル）
npm install --save-dev progress-agent
```

ローカル利用：

```bash
npx progress-agent --help
```

---

### Git（手動インストール）

```bash
git clone https://github.com/<your-org>/progress-agent.git
cd progress-agent
npm install
npm link
```

---

## ⚡ Quick Start / クイックスタート

```bash
# 1. Initialize in your project
progress-agent init

# 2. Start watching git changes (recommended)
progress-agent watch --interval 120

# 3. Before giving instructions to Claude
progress-agent pre "Investigate activity insert issue"

# 4. After Claude finishes a task
progress-agent post "Root cause: payload mismatch. Next: fix schema"

# 5. If Claude crashes or next day restart
progress-agent resume-prompt | pbcopy
claude -r
# → paste the prompt
```

---

## 🧠 Core Concepts / 基本コンセプト

### What progress-agent records

- **Facts**: git status / diff (automatic)
- **Intent**: what you were about to do (`pre`)
- **Result**: what you learned / next step (`post`)
- **Recovery hints**: resume prompt for Claude

### What it does NOT do

- It does not replace `claude -r`
- It does not store full chat logs
- It does not make decisions for you

It complements Claude, git, and your workflow.

---

## 📁 Generated Files / 生成されるファイル

### `CLAUDE_PROGRESS.md`

**Role:** Latest summarized progress (always overwritten)

Contents:
- Current goal
- Git status & changed files
- Last snapshot info
- Next steps

📌 **When to read**
- At the beginning of the day
- After a crash
- Automatically included in `resume-prompt`

---

### `.progress-agent/snapshots/*.json`

**Role:** Historical snapshots (time-series recovery log)

Snapshot types:
- `pre_*.json` – before instruction
- `post_*.json` – after instruction
- `tick_*.json` – auto snapshot (watch)
- `manual_*.json` – manual snapshot

Used by:
- `progress-agent list`
- `progress-agent tail`
- `progress-agent doctor`

---

### `.progress-agent/config.json`

**Role:** Internal metadata (do not edit manually)

- Project root
- Watch interval
- Snapshot retention
- Last snapshot info

---

### `CLAUDE.md` / `PROGRESS_AGENT.md`

**Role:** Working rules for Claude in this repository

- Safe, non-destructive modification
- Can be skipped with `--no-edit-claude`

---

## 🛠 Commands / コマンド一覧

### `init`
Initialize progress-agent files.

```bash
progress-agent init
```

---

### `watch`
Automatically snapshot git changes.

```bash
progress-agent watch --interval 120
```

---

### `pre`
Force snapshot before instruction.

```bash
progress-agent pre "What you are about to do"
```

---

### `post`
Force snapshot after instruction.

```bash
progress-agent post "Result / next steps"
```

---

### `snapshot`
Manual snapshot.

```bash
progress-agent snapshot --note "Checkpoint before refactor"
```

---

### `list` / `tail`
View snapshot history.

```bash
progress-agent list
progress-agent tail -n 10
```

---

### `doctor`
Diagnose recovery readiness.

```bash
progress-agent doctor
```

---

### `resume-prompt`
Generate a paste-ready prompt for Claude.

```bash
progress-agent resume-prompt | pbcopy
claude -r
```

---

## 🔁 Typical Workflow / 推奨運用フロー

1. Start watch in a separate terminal  
   `progress-agent watch --interval 120`
2. Before instruction  
   `progress-agent pre "...intent..."`
3. Work with Claude
4. After instruction  
   `progress-agent post "...result / next..."`
5. Crash or next day  
   - `progress-agent doctor`
   - `progress-agent resume-prompt`

---

## 📌 Philosophy

progress-agent is intentionally:

- **Simple**
- **File-based**
- **Git-friendly**
- **Resilient**

It acts like a silent assistant that preserves context,
so future-you (or Claude) can always resume work confidently.

---

## 📜 License

MIT
