import { describe, expect, it } from "vitest";
import { recordTokensToLinks, trimPartialToken } from "./chatMarkdownText.js";

describe("recordTokensToLinks", () => {
  it("turns record tokens into record: links, keeping colons in ids", () => {
    expect(recordTokensToLinks("See [[record:calendar:event-3:cal:x|Dinner]] now")).toBe("See [Dinner](<record:calendar:event-3:cal:x>) now");
  });

  it("falls back to the id as label and escapes brackets", () => {
    expect(recordTokensToLinks("[[record:notes:note-1]]")).toBe("[note-1](<record:notes:note-1>)");
    expect(recordTokensToLinks("[[record:notes:n|a [b] c]]")).toBe("[[record:notes:n|a [b] c]]");
    expect(recordTokensToLinks("[[record:notes:n|a \\ b]]")).toBe("[a \\\\ b](<record:notes:n>)");
  });

  it("handles a pipe escaped for a table cell", () => {
    expect(recordTokensToLinks("| [[record:notes:36\\|Standup]] | x |")).toBe("| [Standup](<record:notes:36>) | x |");
  });

  it("leaves non-record wikilinks alone", () => {
    expect(recordTokensToLinks("[[Some Title]]")).toBe("[[Some Title]]");
  });
});

describe("trimPartialToken", () => {
  it("drops an unfinished token at the end only", () => {
    expect(trimPartialToken("Look at [[record:no")).toBe("Look at ");
    expect(trimPartialToken("Look at [[record:notes:n|X]")).toBe("Look at ");
    expect(trimPartialToken("Done [[record:notes:n|X]] ok")).toBe("Done [[record:notes:n|X]] ok");
  });
});

import { repairPartialMarkdown, splitMarkdownBlocks } from "./chatMarkdownText.js";
import { highlightCode } from "./codeHighlight.js";

describe("repairPartialMarkdown", () => {
  it("closes an open code fence", () => {
    expect(repairPartialMarkdown("a\n```js\nconst x")).toBe("a\n```js\nconst x\n```");
    expect(repairPartialMarkdown("```\nx\n```")).toBe("```\nx\n```");
  });
  it("drops a half-written table row", () => {
    expect(repairPartialMarkdown("| a | b |\n|---|---|\n| 1 | 2")).toBe("| a | b |\n|---|---|");
    expect(repairPartialMarkdown("| a | b |\n| 1 | 2 |")).toBe("| a | b |\n| 1 | 2 |");
  });
  it("closes dangling emphasis, code and cut-off links", () => {
    expect(repairPartialMarkdown("so **bold")).toBe("so **bold**");
    expect(repairPartialMarkdown("use `fn")).toBe("use `fn`");
    expect(repairPartialMarkdown("see [docs](https://exa")).toBe("see docs");
  });
});

describe("splitMarkdownBlocks", () => {
  it("splits paragraphs but keeps fences and lists whole", () => {
    expect(splitMarkdownBlocks("one\n\ntwo")).toEqual(["one\n", "two"]);
    expect(splitMarkdownBlocks("```\na\n\nb\n```")).toHaveLength(1);
    expect(splitMarkdownBlocks("- a\n\n- b")).toHaveLength(1);
    expect(splitMarkdownBlocks("x[^1]\n\n[^1]: n")).toHaveLength(1);
  });
  it("rejoins to the original text", () => {
    const t = "# H\n\npara\n\n```\ncode\n\nmore\n```\n\nend";
    expect(splitMarkdownBlocks(t).join("\n")).toBe(t);
  });
});

describe("highlightCode", () => {
  it("tags comments, strings, numbers and keywords", () => {
    const kinds = highlightCode('const a = "x"; // hi\nlet n = 42', "ts").filter((t) => t.kind).map((t) => t.kind);
    expect(kinds).toEqual(["keyword", "string", "comment", "keyword", "number"]);
  });
  it("keeps the text intact and leaves unknown languages plain", () => {
    const code = "def f(x):\n  return 'a' # c";
    expect(highlightCode(code, "py").map((t) => t.text).join("")).toBe(code);
    expect(highlightCode(code, "brainfuck")).toEqual([{ text: code }]);
  });
});
