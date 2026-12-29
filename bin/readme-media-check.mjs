#!/usr/bin/env node
import { parseArgs } from "node:util";
import { trackedMarkdown } from "../src/discover.mjs";
import path from "node:path";
import { checkDocument, readDocument, repository } from "../src/check.mjs";

const help = [
  "Usage: readme-media-check [--format=text|json] [--all | README.md ...]",
  "",
  "Check Git-tracked image paths, alt text and light/dark picture fallbacks.",
  "With no arguments, check README.md at the repository root.",
  "Use --all to discover tracked Markdown across the repository.",
  "Use --format=json for a machine-readable report on stdout.",
  "Exit codes: 0 clean, 1 issues found, 2 could not run.",
].join("\n");

const count = (quantity, noun) => quantity + " " + noun + (quantity === 1 ? "" : "s");
const argumentRules = {
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    all: { type: "boolean" },
    format: { type: "string" },
  },
};

function checkFiles(positionals, report, json, all) {
  const cwd = process.cwd();
  const repo = repository(cwd);
  const files = all ? trackedMarkdown(repo) : positionals.length ? positionals : [path.join(repo.root, "README.md")];
  const { totals } = report;
  for (const file of files) {
    const document = readDocument(repo.root, all ? repo.root : cwd, file);
    const { issues, images, checked, skipped } = checkDocument(repo, document);
    if (json) {
      report.files.push({ path: document.file, images, checked, skipped, findings: issues });
    } else {
      const name = /[\u0000-\u001f\u007f-\u009f]/.test(document.file) ? JSON.stringify(document.file) : document.file;
      for (const item of issues) console.error(name + ":" + item.line + " [" + item.code + "] " + item.message);
    }
    totals.files++;
    totals.findings += issues.length;
    totals.images += images;
    totals.checked += checked;
    totals.skipped += skipped;
  }
}

function main() {
  const totals = { files: 0, images: 0, checked: 0, skipped: 0, findings: 0 };
  const report = { schemaVersion: 1, files: [], totals, error: null };
  let json = false;
  let errorCode = "usage";
  try {
    // Select an output mode before strict argument validation so usage errors can also be JSON.
    json = parseArgs({ ...argumentRules, strict: false }).values.format === "json";
    const { values, positionals } = parseArgs(argumentRules);
    if (values.format !== undefined && !["json", "text"].includes(values.format)) {
      throw new Error("--format must be text or json.");
    }
    if (values.help) {
      console.log(help);
      return 0;
    }
    if (values.all && positionals.length) throw new Error("--all cannot be combined with explicit paths.");
    errorCode = "operation";
    checkFiles(positionals, report, json, values.all);
  } catch (error) {
    const message = error.stderr?.trim() || error.message;
    if (json) {
      report.error = { code: errorCode, message };
      console.log(JSON.stringify(report));
    } else {
      console.error("readme-media-check: " + message);
    }
    return 2;
  }

  if (json) {
    console.log(JSON.stringify(report));
  } else {
    console.log(
      "Checked " + count(totals.images, "image embed") + " and " + count(totals.checked, "local reference")
      + " across " + count(totals.files, "file") + ". Skipped " + count(totals.skipped, "external or embedded reference")
      + ". Found " + count(totals.findings, "issue") + ".",
    );
  }
  return totals.findings ? 1 : 0;
}

process.exitCode = main();
