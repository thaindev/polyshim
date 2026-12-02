import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  setSearchQuery,
} from "@codemirror/search";
import type { EditorState } from "@codemirror/state";
import { type EditorView, type Panel, type ViewUpdate, runScopeHandlers } from "@codemirror/view";
import { CaseSensitive, ChevronDown, ChevronUp, Regex, Replace, ReplaceAll, WholeWord, X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Root, createRoot } from "react-dom/client";
import { Button, SearchField } from "..";
import styles from "./code.module.css";

/** Counting stops here so huge documents with common queries stay cheap. */
const COUNT_CAP = 1000;

/**
 * Replaces CodeMirror's default find panel with one built from the app's own
 * controls. Pass as `search({ createPanel: createSearchPanel })`.
 */
export function createSearchPanel(view: EditorView): Panel {
  const dom = document.createElement("div");
  dom.className = styles.searchPanel;
  let root: Root | null = createRoot(dom);
  const render = (state: EditorState) => root?.render(<SearchPanel view={view} state={state} />);
  // Synchronous, so the field exists when CodeMirror looks for it to focus.
  flushSync(() => render(view.state));

  return {
    dom,
    top: true,
    mount() {
      // select() alone does not move focus in every engine.
      const field = dom.querySelector<HTMLInputElement>("[main-field]");
      field?.focus();
      field?.select();
    },
    update(u: ViewUpdate) {
      const queryChanged = getSearchQuery(u.startState) !== getSearchQuery(u.state);
      if (queryChanged || u.docChanged || u.selectionSet) render(u.state);
    },
    destroy() {
      const r = root;
      root = null;
      // May run inside a React commit (editor unmount); unmount the nested root afterwards.
      queueMicrotask(() => r?.unmount());
    },
  };
}

function SearchPanel({ view, state }: { view: EditorView; state: EditorState }) {
  const query = getSearchQuery(state);
  const [search, setSearch] = useState(query.search);
  const [replace, setReplace] = useState(query.replace);
  const searchRef = useRef<HTMLInputElement>(null);

  // Follow queries set from outside (e.g. ⌘F with a selection).
  useEffect(() => setSearch(query.search), [query.search]);
  useEffect(() => setReplace(query.replace), [query.replace]);
  // CodeMirror focuses the element marked main-field when ⌘F is pressed again.
  useEffect(() => searchRef.current?.setAttribute("main-field", "true"), []);

  const commit = (patch: Partial<ConstructorParameters<typeof SearchQuery>[0]>) =>
    view.dispatch({
      effects: setSearchQuery.of(
        new SearchQuery({
          search,
          replace,
          caseSensitive: query.caseSensitive,
          regexp: query.regexp,
          wholeWord: query.wholeWord,
          ...patch,
        }),
      ),
    });

  const count = useMemo(() => countMatches(state, query), [state.doc, state.selection, query]);
  const editable = !state.readOnly;

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>, field: "search" | "replace") => {
    // Esc, ⌘G, ⇧⌘G and friends from searchKeymap.
    if (runScopeHandlers(view, e.nativeEvent, "search-panel")) return e.preventDefault();
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (field === "replace") replaceNext(view);
    else (e.shiftKey ? findPrevious : findNext)(view);
  };

  return (
    <>
      <div className={styles.searchRow}>
        <SearchField
          ref={searchRef}
          className={styles.searchField}
          label="Find"
          placeholder="Find"
          value={search}
          onValueChange={(v) => {
            setSearch(v);
            commit({ search: v });
          }}
          onKeyDown={(e) => onKeyDown(e, "search")}
        />
        <span className={[styles.searchCount, count.invalid && styles.searchInvalid].filter(Boolean).join(" ")}>
          {count.label}
        </span>
        <Toggle label="Match case" pressed={query.caseSensitive} onClick={() => commit({ caseSensitive: !query.caseSensitive })}>
          <CaseSensitive size={15} />
        </Toggle>
        <Toggle label="Whole word" pressed={query.wholeWord} onClick={() => commit({ wholeWord: !query.wholeWord })}>
          <WholeWord size={15} />
        </Toggle>
        <Toggle label="Regular expression" pressed={query.regexp} onClick={() => commit({ regexp: !query.regexp })}>
          <Regex size={15} />
        </Toggle>
        <span className={styles.searchDivider} />
        <IconButton label="Previous match (⇧↵)" disabled={!count.total} onClick={() => findPrevious(view)}>
          <ChevronUp size={15} />
        </IconButton>
        <IconButton label="Next match (↵)" disabled={!count.total} onClick={() => findNext(view)}>
          <ChevronDown size={15} />
        </IconButton>
        <IconButton label="Close (Esc)" onClick={() => closeSearchPanel(view)}>
          <X size={15} />
        </IconButton>
      </div>
      {editable && (
        <div className={styles.searchRow}>
          <SearchField
            className={styles.searchField}
            icon={<Replace size={13} aria-hidden />}
            label="Replace"
            placeholder="Replace"
            value={replace}
            onValueChange={(v) => {
              setReplace(v);
              commit({ replace: v });
            }}
            onKeyDown={(e) => onKeyDown(e, "replace")}
          />
          <Button disabled={!count.total} onClick={() => replaceNext(view)}>
            <Replace size={12} aria-hidden /> Replace
          </Button>
          <Button disabled={!count.total} onClick={() => replaceAll(view)}>
            <ReplaceAll size={12} aria-hidden /> All
          </Button>
        </div>
      )}
    </>
  );
}

function Toggle(props: { label: string; pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className={styles.iconButton}
      aria-label={props.label}
      aria-pressed={props.pressed}
      title={props.label}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

function IconButton(props: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className={styles.iconButton}
      aria-label={props.label}
      title={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

/** "3 of 12", capped at COUNT_CAP; `current` is the match the selection sits on. */
function countMatches(state: EditorState, query: SearchQuery): { label: string; total: number; invalid: boolean } {
  if (!query.search) return { label: "", total: 0, invalid: false };
  if (!query.valid) return { label: "Invalid", total: 0, invalid: true };
  const { from, to } = state.selection.main;
  const cursor = query.getCursor(state);
  let total = 0;
  let current = 0;
  for (let r = cursor.next(); !r.done; r = cursor.next()) {
    total++;
    if (r.value.from === from && r.value.to === to) current = total;
    if (total >= COUNT_CAP) break;
  }
  if (total === 0) return { label: "No results", total, invalid: false };
  const totalText = total >= COUNT_CAP ? `${COUNT_CAP}+` : String(total);
  return { label: current ? `${current} of ${totalText}` : `${totalText} found`, total, invalid: false };
}
