import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDocument } from "../src/check.mjs";

function findings(alt, src) {
  return checkDocument({}, { file: "README.md", markdown: "![" + alt + "](" + src + ")" }).issues.map(i => i.code);
}

test("rejects a bare filename even if the URL escapes spaces", () => {
  const src = "https://example.org/Task%20Board.png?raw=true";
  assert.deepEqual(findings("Task Board.PNG", src), ["alt-text"]);
  assert.deepEqual(findings("Task%20Board.png", src), ["alt-text"]);
  assert.deepEqual(findings("Task board with priorities", src), []);
});

test("malformed local encoding yields a path finding rather than a crashed check", () => {
  assert.deepEqual(findings("Task board with priorities", "Task%2Board%XX.png"), ["image-path"]);
});
