import { test } from "node:test";
import assert from "node:assert/strict";
import { trackedMarkdown } from "../src/discover.mjs";

test("sorts supported extensions and skips links and submodules", () => {
  const entries = new Map([
    ["z/guide.md", "100644"], ["assets/sample.png", "100644"],
    ["doc.MDX", "100755"], ["demo.Markdown", "100644"],
    ["alias.md", "120000"], ["dep.md", "160000"], ["README.md.bak", "100644"],
  ]);
  assert.deepEqual(trackedMarkdown({ entries }), ["demo.Markdown", "doc.MDX", "z/guide.md"]);
});

test("conflicts and empty selections cannot produce misleading success", () => {
  assert.throws(() => trackedMarkdown({ entries: [] }), /No tracked/);
  assert.throws(() => trackedMarkdown({ entries: [["guide.md", "unmerged"]] }), /conflict/);
});
