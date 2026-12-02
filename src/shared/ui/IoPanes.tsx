import { BookmarkPlus, Check, CircleX, Copy, X } from "lucide-react";
import { sendToTool } from "../lib/handoff";
import {
  Children,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  type TextareaHTMLAttributes,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Banner, Button } from ".";
import styles from "./io.module.css";
import ui from "./ui.module.css";

const MIN_PANE_PX = 200;
const KEY_STEP = 0.05;
const SPLIT_KEY_PREFIX = "polyshim:split:";

function loadSplit(key: string): number | null {
  try {
    const saved = Number(localStorage.getItem(SPLIT_KEY_PREFIX + key));
    return saved > 0 && saved < 1 ? saved : null;
  } catch {
    return null;
  }
}

function saveSplit(key: string, ratio: number): void {
  try {
    localStorage.setItem(SPLIT_KEY_PREFIX + key, String(ratio));
  } catch {
    // Persistence is a convenience only.
  }
}

/**
 * Side-by-side input/output panes used by text tools, split by a draggable
 * divider. The split lives in CSS variables written straight to the DOM, so
 * dragging never re-renders the panes. The split is remembered per `persistKey`.
 */
export function IoLayout({ persistKey, children }: { persistKey: string; children: ReactNode }) {
  const [first, second] = Children.toArray(children);
  const layout = useRef<HTMLDivElement>(null);
  const divider = useRef<HTMLDivElement>(null);
  const ratio = useRef(0.5);
  const frame = useRef(0);

  const apply = (next: number) => {
    const el = layout.current;
    if (!el) return;
    const width = el.getBoundingClientRect().width;
    const min = width > 0 ? Math.min(0.5, MIN_PANE_PX / width) : 0.1;
    // Rounded so repeated key steps don't drift (0.5 - 0.05 - 0.05 ≠ 0.4).
    ratio.current = Math.round(Math.min(1 - min, Math.max(min, next)) * 1000) / 1000;
    el.style.setProperty("--left", `${ratio.current}fr`);
    el.style.setProperty("--right", `${1 - ratio.current}fr`);
    divider.current?.setAttribute("aria-valuenow", String(Math.round(ratio.current * 100)));
  };

  const commit = (next: number) => {
    apply(next);
    saveSplit(persistKey, ratio.current);
  };

  // Before paint, so a saved split doesn't flash 50/50 first.
  useLayoutEffect(() => {
    const saved = loadSplit(persistKey);
    if (saved !== null) apply(saved);
  }, [persistKey]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    layout.current?.setAttribute("data-dragging", "");
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const x = e.clientX;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const rect = layout.current?.getBoundingClientRect();
      if (rect && rect.width > 0) apply((x - rect.left) / rect.width);
    });
  };

  const endDrag = () => {
    if (!layout.current?.hasAttribute("data-dragging")) return;
    layout.current.removeAttribute("data-dragging");
    saveSplit(persistKey, ratio.current);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowLeft" ? -KEY_STEP : e.key === "ArrowRight" ? KEY_STEP : 0;
    if (!step) return;
    e.preventDefault();
    commit(ratio.current + step);
  };

  return (
    <div ref={layout} className={styles.io}>
      {first}
      <div
        ref={divider}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panes"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={50}
        tabIndex={0}
        className={styles.divider}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => commit(0.5)}
        onKeyDown={onKeyDown}
      />
      {second}
    </div>
  );
}

export function Pane(props: {
  label: string;
  /** Usually text; may be a control (e.g. a view switch) that takes the title's place. */
  title: ReactNode;
  actions?: ReactNode;
  /** The content is from an older input and a new result is on its way: dimmed until it arrives. */
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={styles.pane} aria-label={props.label} aria-busy={props.busy || undefined}>
      <div className={styles.head}>
        <span className={styles.title}>{props.title}</span>
        {props.actions}
      </div>
      {props.children}
    </section>
  );
}

export function PaneTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return (
    <textarea
      spellCheck={false}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      className={styles.textarea}
      {...props}
    />
  );
}

export function PaneError({ message }: { message: string }) {
  return (
    <div className={styles.banner}>
      <Banner tone="error">
        {/* Rust messages start lower case ("invalid base64: …"). */}
        <CircleX size={14} aria-hidden /> {message.charAt(0).toUpperCase() + message.slice(1)}
      </Banner>
    </div>
  );
}

export function ClearButton(props: { onClear: () => void; disabled: boolean }) {
  return (
    <Button onClick={props.onClear} disabled={props.disabled}>
      <X size={12} aria-hidden /> Clear
    </Button>
  );
}

/**
 * Copies `text`; `label` says what (e.g. "Copy payload") when the pane shows
 * more than one thing. With `shortcut`, ⇧⌘C copies too while the button is on
 * screen (tools stay mounted, hidden, when another one is open). Orange unless
 * `primary` is false, for a screen whose main button is another one, or while
 * there is nothing to copy.
 */
export function CopyButton({ text, label = "Copy", shortcut, primary = true }: { text: string; label?: string; shortcut?: boolean; primary?: boolean }) {
  const [copied, setCopied] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  const copyRef = useRef(copy);
  copyRef.current = copy;
  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const el = button.current;
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.key.toLowerCase() !== "c" || !el || el.disabled || el.closest("[hidden]")) return;
      e.preventDefault();
      void copyRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcut]);
  return (
    <Button ref={button} variant={primary && text ? "primary" : undefined} onClick={copy} disabled={!text} title={shortcut ? "Copy (⇧⌘C)" : undefined}>
      {copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
      {copied ? "Copied" : label}
    </Button>
  );
}

/** Keeps `text` in Scratch (as a new note) without leaving this tool. */
export function SaveToScratchButton({ text }: { text: string }) {
  const [saved, setSaved] = useState(false);
  const save = () => {
    sendToTool("scratch", text, { open: false });
    setSaved(true);
    setTimeout(() => setSaved(false), 1200);
  };
  return (
    <button
      type="button"
      className={`${ui.copyIcon} ${saved ? ui.copied : ""}`}
      aria-label="Save to Scratch"
      title={saved ? "Saved to Scratch" : "Save to Scratch: keep this for later"}
      disabled={!text}
      onClick={save}
    >
      {saved ? <Check size={13} /> : <BookmarkPlus size={13} />}
    </button>
  );
}
