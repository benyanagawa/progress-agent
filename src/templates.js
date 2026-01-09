const { nowJstString } = require("./utils");
const { execSync } = require("child_process");

function git(cmd, cwd) {
  return execSync(cmd, { cwd, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" }).trimEnd();
}

function renderClaudeMdSection() {
  return `## progress-agent

このリポジトリでは、クラッシュ/タイムアウト/翌日再開でも復旧できるように、進捗をファイルに永続化する。

### ルール
- 私は基本 \`claude -r\` / \`claude -R\` で作業を再開する前提
- 可能な限り、各作業の区切りで \`CLAUDE_PROGRESS.md\` が最新になるようにする
- 進捗ファイルは「追記で肥大化」させず、常に最新スナップショットとして上書き整理する

### 推奨運用
- 作業開始: \`claude -r\` でセッションを選ぶ（必要ならRenameで repo/branch/next を含める）
- 監視: 別ターミナルで \`progress-agent watch\`
- 手動保存: \`progress-agent snapshot\`
- 再開用プロンプト生成: \`progress-agent resume-prompt\`

### 完了時の合図
- 進捗更新が完了したら最後に一言: \`progress updated.\`
`;
}

function renderClaudeMdNew() {
  return `# Claude Working Rules

このファイルは、このリポジトリにおける Claude Code の作業ルール（常設）です。

${renderClaudeMdSection()}`.trimEnd() + "\n";
}

function renderProgressTemplate(nowJst) {
  return `# Claude Progress

last_updated: ${nowJst}

## goal
- （いま達成したいゴールを1〜3行）

## current_state
- 初期化直後（まだ作業未記録）

## changes_made
- none

## next_steps
1. 作業を開始したら \`progress-agent snapshot\` で状態を記録する
2. 可能なら \`progress-agent watch\` を起動して自動スナップショットにする

## blockers / notes
- none
`;
}

function renderProgressFromGit(root, projectName, { meta = null, note = null } = {}) {
  const nowJst = nowJstString();

  let branch = "(unknown)";
  try { branch = git("git rev-parse --abbrev-ref HEAD", root); } catch {}

  let status = "";
  try { status = git("git status --porcelain", root); } catch {}

  let diffNames = "";
  try { diffNames = git("git diff --name-status", root); } catch {}

  const changedFiles = diffNames
    ? diffNames.split("\n").filter(Boolean).map((l) => `- ${l}`).join("\n")
    : "- none";

  const statusLines = status
    ? status.split("\n").filter(Boolean).map((l) => `- ${l}`).join("\n")
    : "- clean";

  const nextSteps = status ? [
    "差分内容を確認して、意図した変更かチェックする（必要ならテスト実行）",
    "作業単位でコミットする（または WIP のままでも progress は最新化しておく）",
    "再開時は `claude -r/-R` + `progress-agent resume-prompt` を使う"
  ] : [
    "次のタスクを決めて実装を進める",
    "変更が出たら `progress-agent snapshot` で記録する"
  ];

  const snapshotInfo = meta
    ? `- last_snapshot: ${meta.kind} @ ${meta.tsJst} (${meta.file})`
    : `- last_snapshot: (unknown)`;

  const noteBlock = note ? `\n## last_note\n- ${note}\n` : "\n## last_note\n- none\n";

  return `# Claude Progress

last_updated: ${nowJst}

## goal
- （ここは必要に応じて手で更新してOK）
- project: ${projectName}
- branch: ${branch}
${snapshotInfo}

${noteBlock}
## current_state
- git status:
${statusLines}

## changes_made
${changedFiles}

## next_steps
1. ${nextSteps[0]}
2. ${nextSteps[1]}
3. ${nextSteps[2] ?? "（必要なら）"}

## blockers / notes
- （クラッシュ/タイムアウト対策）watchを回しておくと復旧力が上がる
`;
}

function renderResumePrompt({ projectName, root, branch, progress, status, diffNames }) {
  // Keep it paste-ready and explicit
  return `あなたはこのリポジトリの作業を再開します。
以下の情報を読み、現状を要約し、次にやるべき作業を具体的に提案してください。
また、現在の差分状況（git status/diff）と進捗ファイルの整合性を確認してください。

[Project]
- name: ${projectName}
- root: ${root}
- branch: ${branch}

[CLAUDE_PROGRESS.md]
${progress}

[git status --porcelain]
${status || "(clean)"}

[git diff --name-status]
${diffNames || "(none)"}

再開手順：
1) いま何をしていたか（箇条書き）
2) どこから再開すべきか（最短ルート）
3) もし危険な変更や不整合があれば指摘
4) 必要なら CLAUDE_PROGRESS.md を最新化（progress updated.）
`;
}

module.exports = {
  renderClaudeMdSection,
  renderClaudeMdNew,
  renderProgressTemplate,
  renderProgressFromGit,
  renderResumePrompt,
};
