// Deliberately scan image syntax only. Offsets stay aligned with the original file.
const backtick = "\x60";
const blank = (value) => value.replace(/[^\r\n]/g, " ");
const punctuationEscape = /\\([\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e])/g;
const isSpace = (character) => character !== undefined && /[\t\n\f\r ]/.test(character);

function escaped(text, index) {
  let slashes = 0;
  while (index > 0 && text[--index] === "\\") slashes++;
  return slashes % 2 === 1;
}

function maskExamples(text) {
  const open = /^(?: {0,3})(\x60{3,}|~{3,})([^\r\n]*)|<!--|\x60+|<(script|style|pre|code)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gim;
  let result = "";
  let copied = 0;
  for (let match; (match = open.exec(text));) {
    const start = match.index;
    if (escaped(text, start)) continue;
    let end;
    if (match[1]) {
      const [character] = match[1];
      if (character === backtick && match[2].includes(backtick)) {
        open.lastIndex = start + match[1].length;
        continue;
      }
      const close = new RegExp("^ {0,3}" + character + "{" + match[1].length + ",}[ \\t]*\\r?$", "gm");
      close.lastIndex = open.lastIndex;
      const closing = close.exec(text);
      end = closing ? close.lastIndex : text.length;
    } else if (match[0] === "<!--") {
      const close = text.indexOf("-->", open.lastIndex);
      end = close < 0 ? text.length : close + 3;
    } else if (match[3]) {
      const close = new RegExp("</" + match[3] + "\\s*>", "gi");
      close.lastIndex = open.lastIndex;
      end = close.test(text) ? close.lastIndex : text.length;
    } else {
      const close = /\x60+|\r?\n[ \t]*\r?\n/g;
      close.lastIndex = open.lastIndex;
      for (let candidate; (candidate = close.exec(text));) {
        if (!candidate[0].startsWith(backtick)) break;
        if (candidate[0].length === match[0].length) {
          end = close.lastIndex;
          break;
        }
      }
      if (end === undefined) continue;
    }
    result += text.slice(copied, start) + blank(text.slice(start, end));
    copied = end;
    open.lastIndex = end;
  }
  return result + text.slice(copied);
}

export function decodeEntities(value) {
  const named = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (reference, name) => {
    if (!name.startsWith("#")) return named[name.toLowerCase()] ?? reference;
    const hex = name[1].toLowerCase() === "x";
    const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
      ? String.fromCodePoint(code) : "\ufffd";
  });
}

const unescapeMarkdown = (value) => decodeEntities(value.replace(punctuationEscape, "$1"));
const normalizeLabel = (label) => unescapeMarkdown(label).trim().replace(/\s+/g, " ").toLowerCase();

function readBrackets(text, start) {
  let depth = 1;
  for (let index = start + 1; index < text.length; index++) {
    if (text[index] === "\\") {
      index++;
    } else if (text[index] === "[") {
      depth++;
    } else if (text[index] === "]") {
      depth--;
      if (depth === 0) return { value: text.slice(start + 1, index), end: index + 1 };
    }
  }
  return null;
}

function readDestination(text, start) {
  let index = start;
  while (isSpace(text[index])) index++;
  const begin = index;
  if (text[index] === "<") {
    for (index++; index < text.length && !/[\r\n]/.test(text[index]); index++) {
      if (text[index] === "\\") index++;
      else if (text[index] === ">") return { value: text.slice(begin + 1, index), end: index + 1 };
    }
    return null;
  }
  let depth = 0;
  while (index < text.length && !isSpace(text[index])) {
    if (text[index] === ")" && depth === 0) break;
    if (text[index] === "\\" && text[index + 1] !== undefined) index++;
    else if (text[index] === "(") depth++;
    else if (text[index] === ")") depth--;
    index++;
  }
  return depth === 0 ? { value: text.slice(begin, index), end: index } : null;
}

function readTitle(text, start) {
  const opening = text[start];
  const closing = opening === "(" ? ")" : opening;
  if (!["(", "'", "\""].includes(opening)) return null;
  for (let index = start + 1; index < text.length; index++) {
    if (text[index] === "\\") index++;
    else if (text[index] === closing) return index + 1;
  }
  return null;
}

function markdownImage(text, start, definitions) {
  const label = readBrackets(text, start + 1);
  if (!label) return null;
  const alt = unescapeMarkdown(label.value);
  if (text[label.end] === "(") {
    const dest = readDestination(text, label.end + 1);
    if (!dest) return null;
    let end = dest.end;
    while (isSpace(text[end])) end++;
    if (end > dest.end && text[end] !== ")") {
      end = readTitle(text, end);
      if (end === null) return null;
      while (isSpace(text[end])) end++;
    }
    return text[end] === ")" ? { alt, url: unescapeMarkdown(dest.value), end: end + 1 } : null;
  }
  const reference = text[label.end] === "[" ? readBrackets(text, label.end) : null;
  const destination = definitions.get(normalizeLabel(reference?.value || label.value));
  return destination === undefined ? null : { alt, url: destination, end: reference?.end ?? label.end };
}

function definitionMap(text) {
  const definitions = new Map();
  const source = text.replace(/^ {0,3}\[((?:\\.|[^\r\n\]\\])+)\]:[ \t]*([^\r\n]+)/gm, (line, label, destinations) => {
    const parsed = readDestination(destinations, 0);
    if (!parsed?.value) return line;
    const ending = destinations.slice(parsed.end).trim();
    const titleEnd = ending ? readTitle(ending, 0) : null;
    if (ending && (titleEnd === null || ending.slice(titleEnd).trim())) return line;
    const key = normalizeLabel(label);
    if (!definitions.has(key)) definitions.set(key, unescapeMarkdown(parsed.value));
    return blank(line);
  });
  return { source, definitions };
}

function attributes(tag) {
  const attribute = /([^\s=/<>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g;
  const result = new Map();
  const body = tag.replace(/^<\/?[a-z][\w-]*/i, "");
  for (const match of body.matchAll(attribute)) {
    const key = match[1].toLowerCase();
    if (!result.has(key)) result.set(key, decodeEntities(match[2] ?? match[3] ?? match[4] ?? ""));
  }
  return result;
}

function srcsetUrls(value) {
  // A URL may contain commas, notably in data URLs. Commas in the
  // descriptor list are the usual candidate delimiters.
  const urls = [];
  for (let index = 0; index < value.length;) {
    while (isSpace(value[index]) || value[index] === ",") index++;
    const start = index;
    while (index < value.length && !isSpace(value[index])) index++;
    const token = value.slice(start, index);
    if (!token) break;
    urls.push(token.replace(/,+$/, ""));
    if (token.endsWith(",")) continue;
    let depth = 0;
    while (index < value.length) {
      const character = value[index++];
      if (character === "," && depth === 0) break;
      if (character === "(") depth++;
      if (character === ")" && depth > 0) depth--;
    }
  }
  return urls;
}

export function scanImages(markdown) {
  const { source, definitions } = definitionMap(maskExamples(markdown.replace(/^\ufeff/, "")));
  const lines = Array.from(source.matchAll(/\n/g), (match) => match.index);
  const tokens = /!\[|<(\/?)(picture|source|img)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
  const images = [];
  const pictures = [];
  let line = 1;
  let picture;

  for (let token; (token = tokens.exec(source));) {
    if (escaped(source, token.index)) continue;
    while (lines[line - 1] < token.index) line++;
    if (token[0] === "![") {
      const media = markdownImage(source, token.index, definitions);
      if (media) {
        images.push({ line, alt: media.alt, src: media.url, candidates: [] });
        tokens.lastIndex = media.end;
      }
      continue;
    }
    const tag = token[2].toLowerCase();
    if (tag === "picture") {
      if (token[1]) {
        if (picture) picture.closed = true;
        picture = undefined;
      } else {
        picture = { line, sources: [], fallbacks: [], closed: false };
        pictures.push(picture);
      }
      continue;
    }
    if (token[1]) continue;
    const props = attributes(token[0]);
    const candidates = srcsetUrls(props.get("srcset") ?? "");
    if (tag === "source") {
      if (picture) {
        const media = props.get("media")?.trim() ?? "";
        const type = props.get("type")?.trim() ?? "";
        picture.sources.push({
          line, candidates, media, type,
          theme: /\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/i.exec(media)?.[1].toLowerCase(),
          afterFallback: picture.fallbacks.length > 0,
        });
      }
    } else {
      const alt = props.get("alt");
      const role = props.get("role")?.trim().toLowerCase();
      const image = {
        line, alt, candidates, src: props.get("src"), inPicture: Boolean(picture),
        decorative: alt === "" && (role === "presentation" || role === "none"),
      };
      images.push(image);
      if (picture) picture.fallbacks.push(image);
    }
  }
  return { images, pictures };
}
