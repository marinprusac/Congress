import { useCallback, useEffect, useRef, useState } from "react";
import { AI_MESSAGE_MAX_LENGTH } from "@congress/shared-types";
import { RecordFieldEditor, getRecordIcon } from "@congress/congress-ui";
import { setComposing } from "./useVisualViewport";

const DRAFT_PREFIX = "congress.chat.draft.";

function readDraft(key: string): string {
  try {
    return localStorage.getItem(DRAFT_PREFIX + key) ?? "";
  } catch {
    return "";
  }
}

function writeDraft(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(DRAFT_PREFIX + key, value);
    else localStorage.removeItem(DRAFT_PREFIX + key);
  } catch {
    // Storage unavailable; the draft just isn't kept.
  }
}

// Desktop-style keyboards send on Enter; touch keyboards keep Return as newline.
function sendsOnEnter(): boolean {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

interface ComposerProps {
  draftKey: string;
  // Returns false when the send didn't go out (the draft is then kept).
  onSend: (text: string) => Promise<boolean> | boolean;
  running: boolean;
  onStop?: () => void;
  stopping?: boolean;
  disabled?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
}

export function Composer({ draftKey, onSend, running, onStop, stopping, disabled, placeholder = "Message — @ to reference", autoFocus }: ComposerProps) {
  const [text, setText] = useState(() => readDraft(draftKey));
  const [sending, setSending] = useState(false);
  const textRef = useRef(text);
  textRef.current = text;

  // Switching threads swaps in that thread's draft.
  useEffect(() => {
    setText(readDraft(draftKey));
  }, [draftKey]);

  useEffect(() => () => setComposing(false), []);

  const update = (value: string) => {
    setText(value);
    writeDraft(draftKey, value);
  };

  const trimmed = text.trim();
  const tooLong = trimmed.length > AI_MESSAGE_MAX_LENGTH;
  // While a reply is running, sending queues the message to go out when it finishes.
  const canSend = Boolean(trimmed) && !tooLong && !sending && !disabled;
  const [queue, setQueue] = useState<string[]>([]);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const stoppedRef = useRef(false);
  const wasRunning = useRef(running);

  const lastSentRef = useRef("");

  const send = useCallback(async () => {
    const value = textRef.current.trim();
    if (!value || sending || disabled || value.length > AI_MESSAGE_MAX_LENGTH) return;
    if (running) {
      setQueue((q) => [...q, value]);
      setText("");
      writeDraft(draftKey, "");
      return;
    }
    setSending(true);
    lastSentRef.current = value;
    setText("");
    writeDraft(draftKey, "");
    try {
      const ok = await onSend(value);
      if (!ok) {
        setText(value);
        writeDraft(draftKey, value);
      }
    } finally {
      setSending(false);
    }
  }, [draftKey, onSend, running, sending, disabled]);

  // When the reply ends, queued messages go out as one. After Stop they come back into the draft instead.
  useEffect(() => {
    const ended = wasRunning.current && !running;
    wasRunning.current = running;
    if (!ended || queueRef.current.length === 0) return;
    const joined = queueRef.current.join("\n\n");
    setQueue([]);
    if (stoppedRef.current) {
      stoppedRef.current = false;
      const merged = textRef.current.trim() ? `${joined}\n\n${textRef.current}` : joined;
      update(merged);
      return;
    }
    setSending(true);
    void Promise.resolve(onSend(joined))
      .then((ok) => {
        if (!ok) update(textRef.current.trim() ? `${joined}\n\n${textRef.current}` : joined);
      })
      .finally(() => setSending(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const sendRef = useRef(send);
  sendRef.current = send;

  return (
    <div className="chat-composer-wrap">
      {queue.length > 0 ? (
        <ul className="chat-queue" aria-label="Queued messages">
          {queue.map((q, i) => (
            <li key={i} className="chat-queue-item">
              <button
                type="button"
                className="chat-queue-text"
                title="Edit"
                onClick={() => {
                  setQueue((all) => all.filter((_, j) => j !== i));
                  update(textRef.current.trim() ? `${q}\n\n${textRef.current}` : q);
                }}
              >
                <span className="chat-queue-label">Queued</span> {q}
              </button>
              <button type="button" className="chat-queue-remove" aria-label="Remove queued message" onClick={() => setQueue((all) => all.filter((_, j) => j !== i))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    <form
      className="chat-composer"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      onFocus={() => setComposing(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setComposing(false);
      }}
    >
      <div className="chat-composer-field">
        <RecordFieldEditor
          value={text}
          onChange={update}
          placeholder={placeholder}
          className="chat-composer-editor"
          wrapperClassName="record-field chat-composer-editor-wrap"
          renderIcon={getRecordIcon}
          autoFocus={autoFocus}
          onArrowUpEmpty={() => {
            if (!sendsOnEnter() || !lastSentRef.current) return false;
            update(lastSentRef.current);
            return true;
          }}
          onSubmitKey={() => {
            if (!sendsOnEnter()) return false;
            void sendRef.current();
            return true;
          }}
        />
        {tooLong ? <p className="chat-composer-hint">Too long by {trimmed.length - AI_MESSAGE_MAX_LENGTH} characters.</p> : null}
      </div>
      {running ? (
        <>
          {trimmed ? (
            <button type="submit" className="chat-send chat-send--queue" disabled={!canSend} aria-label="Queue message">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 19V5" />
                <path d="m5 12 7-7 7 7" />
              </svg>
            </button>
          ) : null}
          <button
            type="button"
            className="chat-send chat-send--stop"
            onClick={() => {
              stoppedRef.current = true;
              onStop?.();
            }}
            disabled={!onStop || stopping}
            aria-label="Stop reply"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="7" y="7" width="10" height="10" fill="currentColor" />
            </svg>
          </button>
        </>
      ) : (
        <button type="submit" className="chat-send" disabled={!canSend} aria-label="Send">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 19V5" />
            <path d="m5 12 7-7 7 7" />
          </svg>
        </button>
      )}
    </form>
    </div>
  );
}
