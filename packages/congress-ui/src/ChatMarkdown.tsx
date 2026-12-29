import { isValidElement, memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { CapitolRecordResolveResult } from "@congress/shared-types";
import { RecordChip } from "./RecordChip.js";
import { getRecordIcon } from "./RecordTypeIcon.js";
import { useResolvedRecords } from "./useResolvedRecords.js";
import { isRecordHref, recordTokensToLinks, repairPartialMarkdown, splitMarkdownBlocks, trimPartialToken } from "./chatMarkdownText.js";
import { highlightCode } from "./codeHighlight.js";

type ResolvedRecord = Extract<CapitolRecordResolveResult, { url: string }>;

interface ChatMarkdownProps {
  text: string;
  streaming?: boolean;
  onNavigateRecord?: (result: ResolvedRecord) => void;
  // Same-origin paths ("/notes/n/3") navigate in-app instead of reloading.
  onNavigatePath?: (path: string) => void;
  className?: string;
  // Draws a fenced code block of this language as something else (a map); null keeps it as code.
  renderCode?: (lang: string, code: string, streaming: boolean) => ReactNode | null;
}

function ChatRecordChip({ token, label, onNavigate }: { token: string; label: string; onNavigate?: (r: ResolvedRecord) => void }) {
  const { resultsByToken } = useResolvedRecords([token]);
  const result = resultsByToken.get(token);
  if (!result) return <span className="record-chip chat-record-chip" data-record-state="loading">{label}</span>;
  return (
    <RecordChip
      result={result}
      fallbackLabel={label}
      className="record-chip chat-record-chip"
      renderIcon={getRecordIcon}
      onNavigate={onNavigate}
    />
  );
}

// Marks a horizontally scrolling element so CSS can fade the edge with more content.
function useScrollHint<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      el.dataset.fadeRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 2 ? "true" : "false";
      el.dataset.fadeLeft = el.scrollLeft > 2 ? "true" : "false";
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  });
  return ref;
}

function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [
    copied,
    (text) => {
      void navigator.clipboard?.writeText(text).then(() => {
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1500);
      });
    },
  ];
}

function CodeBlock({ lang, code, plain, children }: { lang?: string; code: string; plain?: boolean; children?: ReactNode }) {
  const [copied, copy] = useCopied();
  const [wrap, setWrap] = useState(false);
  const preRef = useScrollHint<HTMLPreElement>();
  const tokens = useMemo(() => (plain ? [] : highlightCode(code, lang)), [plain, code, lang]);
  return (
    <div className="chat-md-code">
      <div className="chat-md-code-bar">
        <span className="chat-md-code-lang">{lang ?? ""}</span>
        <button type="button" className="chat-md-code-btn" onClick={() => setWrap((w) => !w)} aria-pressed={wrap}>
          Wrap
        </button>
        <button type="button" className="chat-md-code-btn" onClick={() => copy(code)} aria-live="polite">
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre ref={preRef} className={wrap ? "chat-md-wrap" : undefined}>
        {plain ? children : (
          <code>
            {tokens.map((t, i) => (t.kind ? <span key={i} className={`tok-${t.kind}`}>{t.text}</span> : t.text))}
          </code>
        )}
      </pre>
    </div>
  );
}

function TableBlock({ children }: { children?: ReactNode }) {
  const [copied, copy] = useCopied();
  const wrapRef = useScrollHint<HTMLDivElement>();
  return (
    <div className="chat-md-table-wrap">
      <div className="chat-md-table" ref={wrapRef}>
        <table>{children}</table>
      </div>
      <button
        type="button"
        className="chat-md-code-btn chat-md-table-copy"
        onClick={() => {
          const rows = wrapRef.current?.querySelectorAll("tr") ?? [];
          copy(Array.from(rows, (tr) => Array.from(tr.children, (c) => (c.textContent ?? "").trim()).join("\t")).join("\n"));
        }}
      >
        {copied ? "Copied" : "Copy table"}
      </button>
    </div>
  );
}

function urlTransform(url: string): string {
  return isRecordHref(url) ? url : defaultUrlTransform(url);
}

interface Handlers {
  onNavigateRecord?: ChatMarkdownProps["onNavigateRecord"];
  onNavigatePath?: ChatMarkdownProps["onNavigatePath"];
  renderCode?: ChatMarkdownProps["renderCode"];
}

// One top-level block. Handlers come through a ref and `streaming` is true only for the
// last block of a live reply, so settled blocks keep identical props and skip re-rendering.
const MarkdownBlock = memo(function MarkdownBlock({ source, streaming, handlers }: { source: string; streaming: boolean; handlers: { current: Handlers } }) {
  const components = useMemo<Components>(
    () => ({
      a({ href, children }) {
        const { onNavigateRecord, onNavigatePath } = handlers.current;
        if (href && isRecordHref(href)) {
          const label = typeof children === "string" ? children : Array.isArray(children) ? children.join("") : String(children ?? "");
          return <ChatRecordChip token={decodeURIComponent(href)} label={label} onNavigate={onNavigateRecord} />;
        }
        const internal = href?.startsWith("/") && !href.startsWith("//");
        return (
          <a
            href={href}
            target={internal ? undefined : "_blank"}
            rel={internal ? undefined : "noreferrer noopener"}
            onClick={(e) => {
              if (!internal || !onNavigatePath || !href) return;
              e.preventDefault();
              onNavigatePath(href);
            }}
          >
            {children}
          </a>
        );
      },
      pre({ children }) {
        const { renderCode } = handlers.current;
        let lang: string | undefined;
        let code: string | null = null;
        if (isValidElement<{ className?: string; children?: ReactNode }>(children)) {
          lang = /language-([\w+#-]+)/.exec(children.props.className ?? "")?.[1];
          code = String(children.props.children ?? "").replace(/\n$/, "");
          if (renderCode && lang) {
            const node = renderCode(lang, code, streaming);
            if (node) return <>{node}</>;
          }
        }
        return code === null ? <CodeBlock code="" plain>{children}</CodeBlock> : <CodeBlock lang={lang} code={code} />;
      },
      table({ children }) {
        return <TableBlock>{children}</TableBlock>;
      },
    }),
    [handlers, streaming],
  );
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={urlTransform} components={components}>
      {source}
    </ReactMarkdown>
  );
});

// Chat replies: GitHub-flavored Markdown with record tokens as live chips.
export const ChatMarkdown = memo(function ChatMarkdown({ text, streaming, onNavigateRecord, onNavigatePath, className, renderCode }: ChatMarkdownProps) {
  const handlers = useRef<Handlers>({});
  handlers.current = { onNavigateRecord, onNavigatePath, renderCode };
  const source = recordTokensToLinks(streaming ? repairPartialMarkdown(trimPartialToken(text)) : text);
  const blocks = splitMarkdownBlocks(source);
  return (
    <div className={`chat-md${className ? ` ${className}` : ""}`}>
      {blocks.map((block, i) => (
        <MarkdownBlock key={i} source={block} streaming={Boolean(streaming) && i === blocks.length - 1} handlers={handlers} />
      ))}
    </div>
  );
});
