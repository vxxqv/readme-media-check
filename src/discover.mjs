// Use the index for enumeration, just as for local image paths. Never walk
// ignored directories or follow Markdown symlinks into another checkout.
export function trackedMarkdown({ entries }) {
  const files = [];
  for (const [file, mode] of entries) {
    if (!/\.(?:md|markdown|mdx)$/i.test(file)) continue;
    if (mode === "unmerged") throw new Error("Resolve the Git conflict in " + JSON.stringify(file) + ".");
    if (mode === "100644" || mode === "100755") files.push(file);
  }
  if (!files.length) throw new Error("No tracked Markdown files found. Stage a document or supply an explicit path.");
  return files.sort();
}
