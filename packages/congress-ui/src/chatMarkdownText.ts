import { parseRecordToken } from "@congress/shared-types";
import { WIKILINK_PATTERN } from "./textSegments.js";

export const RECORD_HREF_PREFIX = "record:";
export const isRecordHref = (href: string) => href.startsWith(RECORD_HREF_PREFIX) || href.startsWith("exhibit:");

// Rewrites `[[record:chamber:id|Label]]` tokens into Markdown links with an
// `record:` href, so the Markdown renderer hands them to the chip component.
export function recordTokensToLinks(text: string): string {
  return text.replace(WIKILINK_PATTERN, (full, rawTarget: string, rawAlias?: string) => {
    // Inside a Markdown table the pipe is written escaped: [[record:x:y\|Label]].
    const target = rawTarget.trim().replace(/\\$/, "");
    const parsed = parseRecordToken(target);
    if (!parsed) return full;
    const label = (rawAlias?.trim() || parsed.id).replace(/([\\[\]])/g, "\\$1");
    return `[${label}](<${target.replace(/[<>]/g, encodeURIComponent)}>)`;
  });
}

// While a reply streams, hide a half-written token at the very end rather
// than flashing its raw syntax.
export function trimPartialToken(text: string): string {
  return text.replace(/\[\[[^\]]*\]?$/, "");
}

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/;

// Makes a half-streamed reply render stably: closes an open code fence, drops a
// half-written table row, and closes dangling `code`/**bold** or a cut-off link
// on the last line, so the layout doesn't jump when the rest arrives.
export function repairPartialMarkdown(text: string): string {
  const lines = text.split("\n");
  let fence: string | null = null;
  for (const line of lines) {
    const m = FENCE_LINE.exec(line);
    if (!m) continue;
    const marker = m[1]!;
    if (fence === null) fence = marker;
    else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
  }
  if (fence !== null) return `${text}\n${fence}`;

  const lastIndex = lines.length - 1;
  let last = lines[lastIndex] ?? "";
  const trimmed = last.trim();
  if (trimmed.startsWith("|") && !trimmed.endsWith("|")) {
    lines.pop();
    return lines.join("\n");
  }
  if (FENCE_LINE.test(last)) return text;
  last = last.replace(/\[([^\]\n]*)\]\([^)\n]*$/, "$1");
  if ((last.match(/`/g)?.length ?? 0) % 2 === 1) last += "`";
  if ((last.match(/\*\*/g)?.length ?? 0) % 2 === 1) last += "**";
  lines[lastIndex] = last;
  return lines.join("\n");
}

const LIST_OR_QUOTE_START = /^(?:[-*+]\s|\d+[.)]\s|>|\[)/;

// Splits Markdown into top-level blocks at blank lines outside code fences, so a
// streaming reply re-renders only its last block. It never splits before a list
// item, quote or `[` line, and not at all when footnotes are in play.
export function splitMarkdownBlocks(text: string): string[] {
  if (text.includes("[^")) return [text];
  const lines = text.split("\n");
  const blocks: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const m = FENCE_LINE.exec(line);
    if (m) {
      const marker = m[1]!;
      if (fence === null) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
    }
    current.push(line);
    if (fence !== null || line.trim() !== "") continue;
    const next = lines[i + 1];
    if (next === undefined || next.trim() === "" || /^\s/.test(next) || LIST_OR_QUOTE_START.test(next)) continue;
    blocks.push(current.join("\n"));
    current = [];
  }
  if (current.length) blocks.push(current.join("\n"));
  return blocks;
}
