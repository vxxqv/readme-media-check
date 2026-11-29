#!/usr/bin/env node
import { parseArgs } from "node:util";
import path from "node:path";
import { checkDocument, readDocument, repository } from "../src/check.mjs";

const help = [
  "Usage: readme-media-check [README.md ...]",
  "",
  "Check Git-tracked image paths, alt text and light/dark picture fallbacks.",
  "With no arguments, check README.md at the repository root.",
  "Exit codes: 0 clean, 1 issues found, 2 could not run.",
].join("\n");

const count = (quantity, noun) => quantity + " " + noun + (quantity === 1 ? "" : "s");

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" } },
  });
  if (values.help) {
    console.log(help);
    return 0;
  }
  const cwd = process.cwd();
  const repo = repository(cwd);
  const files = positionals.length ? positionals : [path.join(repo.root, "README.md")];
  const totals = { findings: 0, images: 0, checked: 0, skipped: 0 };
  for (const file of files) {
    const document = readDocument(repo.root, cwd, file);
    const { issues, images, checked, skipped } = checkDocument(repo, document);
    const name = /[\u0000-\u001f\u007f-\u009f]/.test(document.file) ? JSON.stringify(document.file) : document.file;
    for (const item of issues) console.error(name + ":" + item.line + " [" + item.code + "] " + item.message);
    totals.findings += issues.length;
    totals.images += images;
    totals.checked += checked;
    totals.skipped += skipped;
  }
  console.log(
    "Checked " + count(totals.images, "image embed") + " and " + count(totals.checked, "local reference")
    + " across " + count(files.length, "file") + ". Skipped " + count(totals.skipped, "external or embedded reference")
    + ". Found " + count(totals.findings, "issue") + ".",
  );
  return totals.findings ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (error) {
  const detail = error.stderr?.trim() || error.message;
  console.error("readme-media-check: " + detail);
  process.exitCode = 2;
}
