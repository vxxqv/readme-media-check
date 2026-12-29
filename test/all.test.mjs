import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { test } from "node:test";

function project(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "media-all-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q");
  mkdirSync(path.join(root, "docs"));
  function write(name, body, tracked = true) {
    writeFileSync(path.join(root, name), body);
    if (tracked) git("add", "--", name);
  }
  write("README.md", "# Hello");
  write("guide.png", "image");
  write("docs/Help page.MD", "![Board state](../guide.png)");
  write("docs/api.markdown", "![Board state](absent.png)");
  write("draft.md", "![logo](missing.png)", false);
  const run = (file, args, inputs = {}) => spawnSync(process.execPath, [
    fileURLToPath(new URL("../" + file, import.meta.url)), ...args,
  ], { cwd: path.join(root, "docs"), encoding: "utf8",
    env: { ...process.env, GITHUB_WORKSPACE: root, INPUT_PATHS: "", ...inputs } });
  return {
    cli: (...args) => run("bin/readme-media-check.mjs", ["--format=json", ...args]),
    action: (inputs) => run("action.mjs", [], inputs),
  };
}

test("nested CLI discovery reports all staged documents, ignoring untracked drafts", t => {
  const { cli } = project(t);
  const result = cli("--all");
  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.files.map(f => f.path), ["README.md", "docs/Help page.MD", "docs/api.markdown"]);
  assert.deepEqual(report.totals, { files: 3, images: 2, findings: 1, checked: 2, skipped: 0 });
  assert.equal(report.files[2].findings[0].code, "not-tracked");
  assert.equal(cli().status, 0);
  const conflict = cli("--all", "api.markdown");
  assert.equal(conflict.status, 2);
  assert.equal(JSON.parse(conflict.stdout).error.code, "usage");
});

test("the action uses the same scope and rejects ambiguous inputs", t => {
  const { action } = project(t);
  assert.equal(action({ INPUT_ALL: "false" }).status, 0);
  const result = action({ INPUT_ALL: "true" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /docs\/api.markdown:1 \[not-tracked\]/);
  assert.match(result.stdout, /checked 3 file/);
  assert.equal(action({ INPUT_ALL: "true", INPUT_PATHS: "README.md" }).status, 2);
  assert.equal(action({ INPUT_ALL: "maybe" }).status, 2);
});
