import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { test } from "node:test";
import { scanImages } from "../src/scan.mjs";
import { checkDocument, repository } from "../src/check.mjs";

const bin = fileURLToPath(new URL("../bin/readme-media-check.mjs", import.meta.url));
const action = fileURLToPath(new URL("../action.mjs", import.meta.url));
const backtick = "\x60";

function fixture(t) {
  const temp = realpathSync(os.tmpdir());
  const root = realpathSync(mkdtempSync(path.join(temp, "readme-media-check-")));
  assert.equal(path.dirname(root), temp);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe", windowsHide: true });
  const write = (file, text = "locally tracked fixture") => writeFileSync(path.join(root, file), text);
  git("init", "-q");
  mkdirSync(path.join(root, "assets"));
  mkdirSync(path.join(root, "docs"));
  for (const media of ["workflow.png", "Task Board.png", "dark.png", "dark@2x.png", "light.png"]) {
    write("assets/" + media);
  }
  git("add", "assets");
  const run = (...args) => spawnSync(process.execPath, [bin, ...args], {
    cwd: root, encoding: "utf8", windowsHide: true,
  });
  const runAction = (paths = "") => spawnSync(process.execPath, [action], {
    cwd: path.join(root, "docs"),
    env: { ...process.env, INPUT_PATHS: paths, GITHUB_WORKSPACE: root },
    encoding: "utf8", windowsHide: true,
  });
  return { root, write, run, runAction };
}

test("finds inline, angle-bracket and reference images with original line numbers", () => {
  const markdown = [
    "![Pipeline [left branch]](assets/workflow(1).png \"optional title\")",
    "![Board](<assets/Task Board.png>)",
    '[![Build result][CI   status]](https://example.org)',
    "![Pipeline screenshot][]",
    "![Rendered diagram]",
    "",
    "[ci status]: https://example.org/status.svg 'Status'",
    "[Pipeline screenshot]: assets/workflow.png",
    "[Rendered diagram]: <assets/Task Board.png>",
  ].join("\n");
  const { images } = scanImages(markdown);
  assert.deepEqual(images.map(({ line, alt, src }) => [line, alt, src]), [
    [1, "Pipeline [left branch]", "assets/workflow(1).png"],
    [2, "Board", "assets/Task Board.png"],
    [3, "Build result", "https://example.org/status.svg"],
    [4, "Pipeline screenshot", "assets/workflow.png"],
    [5, "Rendered diagram", "assets/Task Board.png"],
  ]);
});

test("ignores fences, comments, escaped starts and code spans", () => {
  const fence = backtick.repeat(3);
  const markdown = [
    "<!--",
    fence,
    "![Commented](ignored.png)",
    "-->",
    fence.repeat(2),
    fence,
    "![Inside longer fence](ignored.png)",
    fence.repeat(2),
    "~~",
    "~~~html",
    '<img src="ignored.png">',
    "~~~",
    "\\" + "![Escaped](ignored.png)",
    backtick + "![Inline code](ignored.png)" + backtick,
    '<pre><img src="ignored.png"></pre>',
    "![Visible picture](actual.png)",
  ].join("\r\n");
  assert.deepEqual(scanImages(markdown).images.map(({ line, src }) => [line, src]), [[16, "actual.png"]]);
});

test("accepts a dark picture and fallback plus GitHub-relative paths from nested docs", (t) => {
  const { root } = fixture(t);
  const markdown = [
    '<picture data-note="A > B">',
    '  <source media="(prefers-color-scheme: dark)"',
    '    srcset="/assets/dark.png, /assets/dark@2x.png 2x">',
    '  <img src="../assets/light.png" alt="Task view &amp; controls">',
    '</picture>',
    '![Assigned tasks](../assets/Task%20Board.png?view=1#top)',
    '<img src="data:image/svg+xml,%3Csvg%3E" alt="" role="presentation">',
    '<img srcset="data:image/png;base64,AAAA 1x, /assets/dark@2x.png 2x" alt="Dark mode task view">',
    '<img src="https://example.org/network-not-used.png" alt="The team dashboard">',
  ].join("\n");
  const outcome = checkDocument(repository(root), { file: "docs/Guide.md", markdown });
  assert.deepEqual(outcome, { issues: [], images: 5, checked: 5, skipped: 3 });
});

test("reports Git case independently from filesystem case, and identifies unstaged and deleted media", (t) => {
  const { root, write } = fixture(t);
  write("assets/draft.png");
  rmSync(path.join(root, "assets", "light.png"));
  const markdown = [
    "![img](Assets/Workflow.png)",
    "![Detailed draft](assets/draft.png)",
    "![Light interface](assets/light.png)",
    "![Broken URI](assets/%zz.png)",
    "![Beyond root](../other/file.png)",
  ].join("\n");
  const { issues } = checkDocument(repository(root), { file: "README.md", markdown });
  assert.deepEqual(issues.map(({ line, code }) => [line, code]), [
    [1, "alt-text"], [1, "wrong-case"], [2, "not-tracked"], [3, "missing-file"],
    [4, "image-path"], [5, "image-path"],
  ]);
  assert.match(issues[1].message, /Use "assets\/workflow\.png"/);
});

test("diagnoses a missing picture fallback, source ordering and dark mode shadowing", (t) => {
  const { root } = fixture(t);
  const markdown = [
    "<picture>",
    '  <source srcset="assets/light.png">',
    '  <source media="(prefers-color-scheme: dark)" srcset="assets/dark.png">',
    '  <img src="assets/light.png" alt="Task board in compact view">',
    '  <source media="(prefers-color-scheme: light)" srcset="assets/missing.png">',
    "</picture>",
    "<picture>",
    '  <source media="(prefers-color-scheme: dark)">',
    "</picture>",
  ].join("\n");
  const { issues } = checkDocument(repository(root), { file: "README.md", markdown });
  assert.deepEqual(issues.map(({ line, code }) => [line, code]), [
    [3, "theme-shadowed"], [5, "picture-order"], [5, "not-tracked"],
    [7, "picture-fallback"], [8, "picture-source"],
  ]);
});

test("CLI reports useful errors and distinguishes usage failures from findings", (t) => {
  const { write, run } = fixture(t);
  write("README.md", "![Timeline of two CI runs](assets/workflow.png)\n");
  write("docs/guide.md", "![Timeline of two CI runs](../assets/Workflow.png)\n");
  const clean = run();
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /1 local reference across 1 file.*Found 0 issues/);
  const dirty = run("README.md", "docs/guide.md");
  assert.equal(dirty.status, 1, dirty.stderr);
  assert.match(dirty.stderr, /docs\/guide\.md:1 \[wrong-case\]/);
  const explicit = run("--format=text", "README.md", "docs/guide.md");
  assert.deepEqual([explicit.status, explicit.stdout, explicit.stderr], [dirty.status, dirty.stdout, dirty.stderr]);
  assert.equal(run("--help").status, 0);
  assert.equal(run("--does-not-exist").status, 2);
  assert.equal(run("--format=unknown").status, 2);
  assert.equal(run("absent.md").status, 2);
});

test("JSON mode emits one clean report with counters and no text diagnostics", (t) => {
  const { write, run } = fixture(t);
  write("README.md", [
    "![Timeline of two CI runs](assets/workflow.png)",
    "![Current build status](https://example.org/no-request.svg)",
  ].join("\n"));
  const result = run("--format=json");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), {
    schemaVersion: 1,
    files: [
      { path: "README.md", images: 2, checked: 1, skipped: 1, findings: [] },
    ],
    totals: { files: 1, images: 2, checked: 1, skipped: 1, findings: 0 },
    error: null,
  });
});

test("JSON mode preserves per-file findings and exits with status 1", (t) => {
  const { write, run } = fixture(t);
  write("README.md", "![Workflow graph](assets/workflow.png)");
  write("docs/guide.md", "# Guide\n\n![Workflow graph](../assets/Workflow.png)");
  const result = run("--format", "json", "README.md", "docs/guide.md");
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr, "");
  const report = JSON.parse(result.stdout);
  assert.equal(report.error, null);
  assert.deepEqual(report.totals, { files: 2, images: 2, checked: 2, skipped: 0, findings: 1 });
  assert.deepEqual(report.files.map((file) => file.path), ["README.md", "docs/guide.md"]);
  assert.deepEqual(report.files[0].findings, []);
  assert.equal(report.files[1].findings.length, 1);
  const [finding] = report.files[1].findings;
  assert.equal(finding.line, 3);
  assert.equal(finding.code, "wrong-case");
  assert.match(finding.message, /Use "assets\/workflow\.png"/);
});

test("JSON mode keeps the schema on operational and usage errors", (t) => {
  const { write, run } = fixture(t);
  write("README.md", "![Workflow graph](assets/workflow.png)");

  const operationalResult = run("--format=json", "README.md", "absent.md");
  assert.equal(operationalResult.status, 2);
  assert.equal(operationalResult.stderr, "");
  const operational = JSON.parse(operationalResult.stdout);
  assert.equal(operational.schemaVersion, 1);
  assert.deepEqual(operational.totals, { files: 1, images: 1, checked: 1, skipped: 0, findings: 0 });
  assert.equal(operational.files[0].path, "README.md");
  assert.equal(operational.error.code, "operation");
  assert.match(operational.error.message, /absent\.md/);

  const usageResult = run("--format=json", "--does-not-exist");
  assert.equal(usageResult.status, 2);
  assert.equal(usageResult.stderr, "");
  const usage = JSON.parse(usageResult.stdout);
  assert.equal(usage.schemaVersion, 1);
  assert.deepEqual(usage.files, []);
  assert.deepEqual(usage.totals, { files: 0, images: 0, checked: 0, skipped: 0, findings: 0 });
  assert.equal(usage.error.code, "usage");
  assert.match(usage.error.message, /does-not-exist/);
});

test("Action defaults to the workspace README and accepts literal newline-separated paths", (t) => {
  const { write, runAction } = fixture(t);
  write("README.md", "![Workflow graph](assets/workflow.png)");
  write("docs/Media Guide.md", "# Guide\n\n![Workflow graph](../assets/Workflow.png)");
  const clean = runAction();
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.stderr, "");
  assert.match(clean.stdout, /checked 1 file\(s\), found 0 issue\(s\)/);

  const dirty = runAction("README.md\r\n\r\n  docs/Media Guide.md \r\n");
  assert.equal(dirty.status, 1, dirty.stderr);
  assert.match(dirty.stderr, /docs\/Media Guide\.md:3 \[wrong-case\].*Use "assets\/workflow\.png"/);
  assert.match(dirty.stdout, /checked 2 file\(s\), found 1 issue\(s\)/);
});

test("Action logs repository-controlled paths as data, including legacy runner command prefixes", (t) => {
  const { write, runAction } = fixture(t);
  write("README.md", [
    '![Workflow graph](assets/%23%23%5Bwarning%5Dlegacy.png)',
    '![Workflow graph](assets/%0A%3A%3Awarning%3A%3Amodern.png)',
  ].join("\n"));
  const result = runAction();
  assert.equal(result.status, 1, result.stderr);
  const diagnostics = result.stderr.trim().split(/\r?\n/);
  assert.equal(diagnostics.length, 2);
  assert.match(diagnostics[0], /^readme-media-check: README\.md:1 \[not-tracked\].*##\\u005bwarning]legacy/);
  assert.match(diagnostics[1], /^readme-media-check: README\.md:2 \[not-tracked\].*\\u003a\\u003awarning/);
  assert.doesNotMatch(result.stderr, /##\[|::/);
});

test("Action returns an operational failure for unavailable or absolute paths", (t) => {
  const { root, write, runAction } = fixture(t);
  write("README.md", "![Workflow graph](assets/workflow.png)");
  const unavailable = runAction("docs/absent##[warning].md");
  assert.equal(unavailable.status, 2);
  assert.match(unavailable.stderr, /could not run:.*absent##\\u005bwarning]/);
  assert.doesNotMatch(unavailable.stderr, /##\[/);
  const absolute = runAction(path.join(root, "README.md"));
  assert.equal(absolute.status, 2);
  assert.match(absolute.stderr, /Use a repository-relative README path/);
});
