import path from "node:path";
import { checkDocument, readDocument, repository } from "./src/check.mjs";

function logText(value) {
  // Prefixing the line blocks modern workflow commands. Legacy commands can start mid-line.
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
      (character) => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"))
    .replaceAll("##[", "##\\u005b")
    .replaceAll("::", "\\u003a\\u003a");
}

function main() {
  const paths = (process.env.INPUT_PATHS ?? "").split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean);
  if (!paths.length) paths.push("README.md");

  try {
    const repo = repository(process.env.GITHUB_WORKSPACE || process.cwd());
    let findings = 0;
    for (const file of paths) {
      if (path.posix.isAbsolute(file) || path.win32.parse(file).root) {
        throw new Error("Use a repository-relative README path: " + JSON.stringify(file));
      }
      const document = readDocument(repo.root, repo.root, file);
      const { issues } = checkDocument(repo, document);
      for (const item of issues) {
        console.error("readme-media-check: " + logText(document.file + ":" + item.line + " [" + item.code + "] " + item.message));
      }
      findings += issues.length;
    }
    console.log("readme-media-check: checked " + paths.length + " file(s), found " + findings + " issue(s).");
    return findings ? 1 : 0;
  } catch (error) {
    const message = error.stderr?.trim() || error.message;
    console.error("readme-media-check: could not run: " + logText(message));
    return 2;
  }
}

process.exitCode = main();
