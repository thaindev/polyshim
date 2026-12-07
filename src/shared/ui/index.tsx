import { ArrowLeftRight, Check, Copy, Search, X } from "lucide-react";
import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes, useState } from "react";
import styles from "./ui.module.css";

export interface Option<T extends string | number> {
  value: T;
  label: string;
  icon?: ReactNode;
}

export function Segmented<T extends string>(props: {
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Show only icons; labels become accessible names and tooltips. */
  iconOnly?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={props.label} className={styles.segmented}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === props.value}
          aria-label={props.iconOnly ? o.label : undefined}
          title={props.iconOnly ? o.label : undefined}
          className={[styles.segment, props.iconOnly && styles.iconSegment].filter(Boolean).join(" ")}
          onClick={() => props.onChange(o.value)}
        >
          {o.icon}
          {!props.iconOnly && o.label}
        </button>
      ))}
    </div>
  );
}

export function Select<T extends string | number>(props: {
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <select
      aria-label={props.label}
      className={styles.control}
      disabled={props.disabled}
      value={String(props.value)}
      onChange={(e) => {
        const picked = props.options.find((o) => String(o.value) === e.target.value);
        if (picked) props.onChange(picked.value);
      }}
    >
      {props.options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function TextInput({
  mono,
  className,
  onValueChange,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { mono?: boolean; onValueChange?: (value: string) => void }) {
  return (
    <input
      type="text"
      spellCheck={false}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      className={[styles.control, mono && styles.mono, className].filter(Boolean).join(" ")}
      onChange={(e) => onValueChange?.(e.target.value)}
      {...rest}
    />
  );
}

/** Multi-line field styled like `TextInput` (e.g. for PEM keys); resizable vertically. */
export function TextArea({
  mono,
  className,
  onValueChange,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  mono?: boolean;
  onValueChange?: (value: string) => void;
  ref?: Ref<HTMLTextAreaElement>;
}) {
  return (
    <textarea
      spellCheck={false}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      className={[styles.control, styles.textarea, mono && styles.mono, className].filter(Boolean).join(" ")}
      onChange={(e) => onValueChange?.(e.target.value)}
      {...rest}
    />
  );
}

export function Button({
  variant,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary"; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button
      type="button"
      className={[styles.button, variant === "primary" && styles.primary, className].filter(Boolean).join(" ")}
      {...rest}
    />
  );
}

/** Borderless search box with a leading icon and an optional shortcut hint. */
export function SearchField({
  label,
  value,
  onValueChange,
  shortcut,
  className,
  icon = <Search size={13} aria-hidden />,
  ref,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "className"> & {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  shortcut?: string;
  className?: string;
  /** Leading icon; defaults to a magnifier. */
  icon?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}) {
  return (
    <label className={[styles.search, className].filter(Boolean).join(" ")}>
      {icon}
      <input
        ref={ref}
        type="search"
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        aria-label={label}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        {...rest}
      />
      {shortcut && <kbd>{shortcut}</kbd>}
    </label>
  );
}

/** Small muted helper text beside a field; `tone` colors validation results. */
export function Hint(props: { tone?: "ok" | "error"; children: ReactNode }) {
  return <span className={[styles.hint, toneClass(props.tone)].filter(Boolean).join(" ")}>{props.children}</span>;
}

export function toneClass(tone: "ok" | "error" | undefined) {
  return tone === "ok" ? styles.toneOk : tone === "error" ? styles.toneError : undefined;
}

const COPIED_FEEDBACK_MS = 1200;

/** Small icon button that copies `value`, showing a check for a moment. `label` names what is copied. */
export function CopyIconButton({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
  };
  return (
    <button
      type="button"
      className={`${styles.copyIcon} ${copied ? styles.copied : ""}`}
      aria-label={`Copy ${label}`}
      title={copied ? "Copied" : "Copy"}
      onClick={() => void copy()}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}

/** A message above a tool's content; with `onClose`, an ✕ to dismiss it. */
export function Banner(props: { tone: "warning" | "error"; children: ReactNode; onClose?: () => void }) {
  return (
    <div role={props.tone === "error" ? "alert" : "note"} className={`${styles.banner} ${styles[props.tone]}`}>
      {props.onClose ? <span className={styles.bannerText}>{props.children}</span> : props.children}
      {props.onClose && (
        <button type="button" className={styles.bannerClose} aria-label="Dismiss" title="Dismiss" onClick={props.onClose}>
          <X size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}

export function Checkbox(props: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className={styles.check}>
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      {props.children}
    </label>
  );
}

/**
 * The one "reverse" control, in the header next to the direction switch: feeds
 * the output back in as input (or swaps two inputs). `label` is its name and
 * tooltip. Switching the direction itself never touches the input.
 */
export function SwapButton(props: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <Button onClick={props.onClick} disabled={props.disabled} title={props.label} aria-label={props.label}>
      <ArrowLeftRight size={13} aria-hidden />
    </Button>
  );
}

/** Standard header for every tool view; doubles as the window drag area. */
export function ToolHeader(props: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <header className={styles.header} data-tauri-drag-region>
      <div className={styles.headerText} data-tauri-drag-region>
        <h1 className={styles.title}>{props.title}</h1>
        {props.description && <p className={styles.description}>{props.description}</p>}
      </div>
      {props.actions}
    </header>
  );
}
