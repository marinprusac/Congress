// A small, dependency-free highlighter for chat code blocks: comments,
// strings, numbers and keywords. Unknown languages stay plain.
export type CodeToken = { text: string; kind?: "comment" | "string" | "number" | "keyword" };

interface Lang {
  line?: string[];
  block?: [string, string];
  keywords: string;
}

const JS = "const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof in of this super null undefined true false interface type enum implements readonly as void yield static";
const PY = "def class return if elif else for while in not and or is import from as with try except finally raise lambda pass break continue None True False self async await yield global nonlocal del assert";
const SH = "if then else elif fi for while do done case esac function in echo export local return set unset cd exit true false";
const SQL = "select from where insert into values update set delete create table alter drop join left right inner outer on group by order having limit offset as and or not null is in like distinct union all primary key foreign references index";
const C = "int char float double long short unsigned signed void struct enum union typedef static const extern if else for while do switch case break continue return sizeof include define null true false class public private protected new delete template namespace using fn let mut impl trait pub use mod match loop func package go defer chan range map var type interface";

const LANGS: Record<string, Lang> = {
  js: { line: ["//"], block: ["/*", "*/"], keywords: JS },
  python: { line: ["#"], keywords: PY },
  shell: { line: ["#"], keywords: SH },
  sql: { line: ["--"], block: ["/*", "*/"], keywords: SQL },
  c: { line: ["//"], block: ["/*", "*/"], keywords: C },
  css: { block: ["/*", "*/"], keywords: "important" },
  json: { keywords: "true false null" },
  yaml: { line: ["#"], keywords: "true false null" },
  html: { block: ["<!--", "-->"], keywords: "" },
};

const ALIASES: Record<string, string> = {
  javascript: "js", jsx: "js", ts: "js", tsx: "js", typescript: "js", mjs: "js",
  py: "python", python3: "python",
  sh: "shell", bash: "shell", zsh: "shell", shell: "shell",
  go: "c", rust: "c", rs: "c", java: "c", cpp: "c", "c++": "c", cs: "c", csharp: "c", kotlin: "c", swift: "c", php: "c", c: "c",
  yml: "yaml", xml: "html", svg: "html", scss: "css", less: "css",
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");

export function highlightCode(code: string, lang: string | undefined): CodeToken[] {
  const key = lang ? (ALIASES[lang.toLowerCase()] ?? lang.toLowerCase()) : "";
  const def = LANGS[key];
  if (!def || code.length > 20_000) return [{ text: code }];

  const parts: string[] = [];
  if (def.block) parts.push(`(?<block>${escapeRe(def.block[0])}[\\s\\S]*?(?:${escapeRe(def.block[1])}|$))`);
  if (def.line?.length) parts.push(`(?<line>(?:${def.line.map(escapeRe).join("|")})[^\\n]*)`);
  parts.push(`(?<str>"(?:\\\\.|[^"\\\\\\n])*"?|'(?:\\\\.|[^'\\\\\\n])*'?|\`(?:\\\\.|[^\`\\\\])*\`?)`);
  parts.push(`(?<num>\\b\\d[\\d_]*(?:\\.\\d+)?(?:e[+-]?\\d+)?\\b|\\b0x[\\da-f]+\\b)`);
  const words = def.keywords.split(" ").filter(Boolean);
  if (words.length) parts.push(`(?<kw>\\b(?:${words.join("|")})\\b)`);
  const re = new RegExp(parts.join("|"), key === "sql" ? "gi" : "g");

  const out: CodeToken[] = [];
  let last = 0;
  for (const m of code.matchAll(re)) {
    const g = m.groups ?? {};
    const kind = g.block || g.line ? "comment" : g.str ? "string" : g.num ? "number" : g.kw ? "keyword" : undefined;
    if (!kind || m.index === undefined || m[0] === "") continue;
    if (m.index > last) out.push({ text: code.slice(last, m.index) });
    out.push({ text: m[0], kind });
    last = m.index + m[0].length;
  }
  if (last < code.length) out.push({ text: code.slice(last) });
  return out;
}
