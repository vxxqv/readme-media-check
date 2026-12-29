import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { scanImages } from "./scan.mjs";

function git(cwd, ...args) {
  return execFileSync("git", args, {
    cwd, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 32 * 1024 * 1024,
  });
}

export function repository(cwd) {
  const root = realpathSync.native(git(cwd, "rev-parse", "--show-toplevel").trimEnd());
  const entries = new Map();
  const folded = new Map();
  for (const row of git(root, "ls-files", "--cached", "--stage", "-z").split("\0")) {
    const separator = row.indexOf("\t");
    if (separator < 0) continue;
    const file = row.slice(separator + 1);
    const [mode, , stage] = row.slice(0, separator).split(" ");
    if (!entries.has(file)) {
      const key = file.toLowerCase();
      const alternatives = folded.get(key) ?? [];
      alternatives.push(file);
      folded.set(key, alternatives);
    }
    entries.set(file, stage === "0" ? mode : "unmerged");
  }
  return { root, entries, folded };
}

function outside(root, absolute) {
  const relative = path.relative(root, absolute);
  return relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative);
}

export function readDocument(root, cwd, filename) {
  const absolute = realpathSync.native(path.resolve(cwd, filename));
  if (outside(root, absolute)) {
    throw new Error("README must be inside the Git worktree: " + JSON.stringify(filename));
  }
  return {
    file: path.relative(root, absolute).split(path.sep).join("/"),
    markdown: readFileSync(absolute, "utf8"),
  };
}

const external = /^(?:https?:\/\/|\/\/|data:)/i;
const scheme = /^[a-z][a-z0-9+.-]*:/i;
const placeholderAlt = /^(?:(?:an?|the)\s+)?(?:img|image|picture|photo(?:graph)?|graphic|icon|logo|screenshot|illustration|diagram|todo|placeholder|alt(?: text)?)(?:\s+\d+)?$/i;
const quote = JSON.stringify;

function normalizedSource(value, document) {
  const url = value.trim();
  if (!url) return { error: "Give the image a source." };
  if (external.test(url)) return { external: true };
  if (scheme.test(url)) return { error: "Unsupported image URL " + quote(url) + "." };

  let source;
  try {
    source = decodeURIComponent(url.split(/[?#]/, 1)[0]);
  } catch {
    return { error: "Invalid percent encoding in " + quote(url) + "." };
  }
  if (!source || /[\\\0]/.test(source)) {
    return { error: "Use a repository file path with forward slashes: " + quote(url) + "." };
  }
  const file = source.startsWith("/")
    ? path.posix.normalize(source.slice(1))
    : path.posix.join(path.posix.dirname(document), source);
  if (file === ".." || file.startsWith("../")) {
    return { error: "Image path leaves the repository: " + quote(url) + "." };
  }
  return { file };
}

function meaningfulAlt(value, references) {
  if (!value) return false;
  const alt = value.trim().replace(/\s+/g, " ");
  if (!alt || placeholderAlt.test(alt)) return false;
  return !references.some((reference) => {
    const pathname = reference.trim().split(/[?#]/, 1)[0];
    if (alt === pathname) return true;
    const filenameMatches = (source) => {
      const name = path.posix.basename(source).replace(/\s+/g, " ");
      return /\.[a-z0-9]{2,5}$/i.test(name) && alt.toLowerCase() === name.toLowerCase();
    };
    if (filenameMatches(pathname)) return true;
    try {
      const decoded = decodeURIComponent(pathname);
      return alt === decoded || filenameMatches(decoded);
    } catch {
      // Local path validation reports malformed escapes separately.
      return false;
    }
  });
}

export function checkDocument(repo, document) {
  const { images, pictures } = scanImages(document.markdown);
  const issues = [];
  let checked = 0;
  let skipped = 0;
  const issue = (line, code, message) => issues.push({ line, code, message });

  function checkSource(source, line) {
    const result = normalizedSource(source, document.file);
    if (result.external) {
      skipped++;
      return;
    }
    if (result.error) {
      issue(line, "image-path", result.error);
      return;
    }
    const { file } = result;
    checked++;
    const mode = repo.entries.get(file);
    if (mode === undefined) {
      const aliases = repo.folded.get(file.toLowerCase());
      issue(line, aliases ? "wrong-case" : "not-tracked", aliases
        ? quote(file) + " has different casing in Git. Use " + aliases.map(quote).join(" or ") + "."
        : quote(file) + " is absent from Git's index. Correct the path or stage the file.");
    } else if (mode !== "100644" && mode !== "100755") {
      issue(line, "not-a-file", quote(file) + " must be a regular, resolved file in Git.");
    } else {
      const absolute = path.join(repo.root, ...file.split("/"));
      let available;
      try {
        available = lstatSync(absolute).isFile() && !outside(repo.root, realpathSync.native(absolute));
      } catch {
        available = false;
      }
      if (!available) {
        issue(line, "missing-file", quote(file) + " is tracked but unavailable in this worktree.");
      }
    }
  }

  for (const image of images) {
    const references = [...new Set([image.src, ...image.candidates].filter((value) => value?.trim()))];
    if (!image.decorative && !meaningfulAlt(image.alt, references)) {
      issue(image.line, "alt-text", "Describe what the image adds to the README.");
    }
    if (!references.length && !image.inPicture) {
      issue(image.line, "image-source", "Give the image a nonempty src or srcset.");
    }
    for (const reference of references) checkSource(reference, image.line);
  }

  for (const picture of pictures) {
    if (!picture.closed) issue(picture.line, "picture-close", "Close the picture with </picture>.");
    if (picture.fallbacks.length !== 1 || !picture.fallbacks[0].src?.trim()) {
      issue(picture.line, "picture-fallback", "Give the picture one fallback <img> with a nonempty src.");
    }
    let generalSource;
    for (const source of picture.sources) {
      if (!source.candidates.length) {
        issue(source.line, "picture-source", "Give the <source> a nonempty srcset.");
      }
      if (source.afterFallback) {
        issue(source.line, "picture-order", "Move the <source> before the fallback <img>.");
      }
      if (source.theme && generalSource && source.candidates.length && !source.afterFallback) {
        issue(source.line, "theme-shadowed", "The " + source.theme + " source follows an unconditional source on line "
          + generalSource.line + ". Put theme sources first.");
      }
      if (!source.media && !source.type && source.candidates.length && !source.afterFallback) {
        generalSource ??= source;
      }
      for (const candidate of new Set(source.candidates)) checkSource(candidate, source.line);
    }
  }

  return { issues: issues.sort((left, right) => left.line - right.line), images: images.length, checked, skipped };
}
