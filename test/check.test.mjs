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
  return { root, write };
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
  const { root, write } = fixture(t);
  const run = (...args) => spawnSync(process.execPath, [bin, ...args], {
    cwd: root, encoding: "utf8", windowsHide: true,
  });
  write("README.md", "![Timeline of two CI runs](assets/workflow.png)\n");
  write("docs/guide.md", "![Timeline of two CI runs](../assets/Workflow.png)\n");
  const clean = run();
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /1 local reference across 1 file.*Found 0 issues/);
  const dirty = run("README.md", "docs/guide.md");
  assert.equal(dirty.status, 1, dirty.stderr);
  assert.match(dirty.stderr, /docs\/guide\.md:1 \[wrong-case\]/);
  assert.equal(run("--help").status, 0);
  assert.equal(run("--does-not-exist").status, 2);
  assert.equal(run("absent.md").status, 2);
});
