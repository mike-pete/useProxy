"use client";

import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DiffOnMount, OnMount } from "@monaco-editor/react";
import { findNodeAtLocation, parseTree, type Node } from "jsonc-parser";
import type { editor } from "monaco-editor";
import type { ProxyEntry, ProxyIssue } from "use-proxy";
import { format } from "./format";

const Editor = lazy(() => import("@monaco-editor/react"));
const DiffEditor = lazy(() => import("@monaco-editor/react").then((m) => ({ default: m.DiffEditor })));

const MAX_EDITOR_HEIGHT = 400;

const EDITOR_OPTIONS: editor.IStandaloneEditorConstructionOptions = {
  minimap: { enabled: false },
  lineNumbers: "on",
  lineNumbersMinChars: 2,
  glyphMargin: false,
  overviewRulerLanes: 0,
  hideCursorInOverviewRuler: true,
  overviewRulerBorder: false,
  folding: false,
  fontSize: 12,
  tabSize: 2,
  wordWrap: "on",
  scrollBeyondLastLine: false,
  automaticLayout: true,
};

const DIFF_OPTIONS: editor.IDiffEditorConstructionOptions = {
  ...EDITOR_OPTIONS,
  renderSideBySide: true,
  // Monaco falls back to inline below 900px wide, which is always the case in the panel.
  useInlineViewWhenSpaceIsLimited: false,
  originalEditable: false,
  renderOverviewRuler: false,
};

/** Replace only the span that differs, so the diff editor can carry its highlights across the update. */
function patchModel(model: editor.ITextModel | null, next: string) {
  if (!model) return;
  const prev = model.getValue();
  if (prev === next) return;

  let start = 0;
  const shortest = Math.min(prev.length, next.length);
  while (start < shortest && prev[start] === next[start]) start++;
  let prevEnd = prev.length;
  let nextEnd = next.length;
  while (prevEnd > start && nextEnd > start && prev[prevEnd - 1] === next[nextEnd - 1]) {
    prevEnd--;
    nextEnd--;
  }

  const from = model.getPositionAt(start);
  const to = model.getPositionAt(prevEnd);
  model.applyEdits([
    {
      range: { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column },
      text: next.slice(start, nextEnd),
    },
  ]);
}

/**
 * The wrapper swaps whole models whenever `original`/`modified` change, which blanks the diff
 * highlights until Monaco recomputes. So it only ever gets the initial values, and updates go through patchModel.
 */
function DiffView({
  original,
  modified,
  height,
  base,
  onMount,
}: {
  original: string;
  modified: string;
  height: number;
  base: string;
  onMount: (code: editor.ICodeEditor, monaco: Parameters<OnMount>[1]) => void;
}) {
  const [initial] = useState({ original, modified });
  const [diffEditor, setDiffEditor] = useState<editor.IStandaloneDiffEditor | null>(null);

  useEffect(() => {
    patchModel(diffEditor?.getOriginalEditor().getModel() ?? null, original);
  }, [diffEditor, original]);

  useEffect(() => {
    patchModel(diffEditor?.getModifiedEditor().getModel() ?? null, modified);
  }, [diffEditor, modified]);

  return (
    <DiffEditor
      height={height}
      language="json"
      theme="vs-dark"
      originalModelPath={`${base}.original.json`}
      modifiedModelPath={`${base}.modified.json`}
      original={initial.original}
      modified={initial.modified}
      onMount={
        ((instance, instanceMonaco) => {
          setDiffEditor(instance);
          onMount(instance.getModifiedEditor(), instanceMonaco);
        }) satisfies DiffOnMount
      }
      options={DIFF_OPTIONS}
    />
  );
}

/** True if the value survives JSON.stringify/parse unchanged (no Date, Map, undefined, functions, cycles...). */
function isPlainJson(value: unknown, path = new Set<object>()): boolean {
  if (value === null) return true;
  switch (typeof value) {
    case "string":
    case "boolean":
      return true;
    case "number":
      return Number.isFinite(value);
    case "object": {
      if (path.has(value)) return false;
      path.add(value);
      let ok: boolean;
      if (Array.isArray(value)) {
        ok = value.every((item) => isPlainJson(item, path));
      } else {
        const proto = Object.getPrototypeOf(value);
        ok = (proto === Object.prototype || proto === null) && Object.values(value).every((item) => isPlainJson(item, path));
      }
      path.delete(value);
      return ok;
    }
    default:
      return false;
  }
}

/** The node an issue points at, or its closest ancestor (a missing key points at its parent object). */
function locate(tree: Node | undefined, path: readonly PropertyKey[]): Node | undefined {
  if (!tree) return undefined;
  const segments = path.map((segment) => (typeof segment === "number" ? segment : String(segment)));
  for (let length = segments.length; length >= 0; length--) {
    const node = findNodeAtLocation(tree, segments.slice(0, length));
    if (node) return node;
  }
  return undefined;
}

function validate(text: string, schema: ProxyEntry["schema"]): { parsed: unknown; syntaxError: boolean; issues: readonly ProxyIssue[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { parsed: undefined, syntaxError: true, issues: [] };
  }
  const result = schema?.safeParse(parsed);
  return { parsed, syntaxError: false, issues: result && !result.success ? result.error.issues : [] };
}

const describe = (issue: ProxyIssue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`;

export function StateEditor({ entry }: { entry: ProxyEntry }) {
  const editable = useMemo(() => isPlainJson(entry.value), [entry.value]);
  const external = useMemo(() => (editable ? JSON.stringify(entry.value, null, 2) : ""), [editable, entry.value]);

  // Overridden values show against the real one, if the real one can be shown as JSON too.
  const proxiedEditable = useMemo(() => isPlainJson(entry.proxied), [entry.proxied]);
  const original = useMemo(() => (proxiedEditable ? JSON.stringify(entry.proxied, null, 2) : ""), [proxiedEditable, entry.proxied]);
  const diff = entry.overridden && proxiedEditable;

  // null follows the live value; a string is the user's unsent edit.
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null && draft === external) setDraft(null);

  const [instance, setInstance] = useState<editor.ICodeEditor | null>(null);
  const [height, setHeight] = useState(60);
  const monaco = useRef<Parameters<OnMount>[1] | null>(null);

  const text = draft ?? external;

  // The value React last pushed into the editor, so its own updates aren't mistaken for typing.
  const textRef = useRef(text);
  const entryRef = useRef(entry);
  useLayoutEffect(() => {
    textRef.current = text;
    entryRef.current = entry;
  });

  const { syntaxError, issues } = useMemo(() => validate(text, entry.schema), [text, entry.schema]);

  // Zod issues become warning squiggles on the field they name.
  useEffect(() => {
    const model = instance?.getModel();
    if (!instance || !monaco.current || !model) return;
    const tree = parseTree(text);
    monaco.current.editor.setModelMarkers(
      model,
      "use-proxy",
      issues.map((issue) => {
        const node = locate(tree, issue.path);
        const start = model.getPositionAt(node?.offset ?? 0);
        const end = model.getPositionAt(node ? node.offset + node.length : text.length);
        return {
          severity: monaco.current!.MarkerSeverity.Warning,
          message: describe(issue),
          startLineNumber: start.lineNumber,
          startColumn: start.column,
          endLineNumber: end.lineNumber,
          endColumn: end.column,
        };
      }),
    );
  }, [instance, text, issues]);

  // `code` is the editable editor: the plain one, or the modified side of the diff.
  const attach = (code: editor.ICodeEditor, instanceMonaco: Parameters<OnMount>[1]) => {
    monaco.current = instanceMonaco;
    const fit = () => setHeight(Math.min(code.getContentHeight(), MAX_EDITOR_HEIGHT));
    code.onDidContentSizeChange(fit);
    code.onDidChangeModelContent(() => {
      const value = code.getValue();
      if (value === textRef.current) return;
      setDraft(value);
      // Valid input goes straight to the app; invalid input stays a draft until it passes.
      const { parsed, syntaxError, issues } = validate(value, entryRef.current.schema);
      if (!syntaxError && issues.length === 0) entryRef.current.setValue(parsed);
    });
    fit();
    setInstance(code);
  };

  const realLine = entry.overridden && !diff && (
    <div className="mt-1.5 break-all text-neutral-500">real: {format(entry.proxied)}</div>
  );

  if (!editable) {
    return (
      <div className="mt-1.5 text-neutral-500">
        Read-only: this value has types JSON can&apos;t represent (functions, Dates, Maps, undefined, cycles…).
        <div className="break-all text-neutral-200">{format(entry.value)}</div>
        {realLine}
      </div>
    );
  }

  const base = `use-proxy/${entry.id.replace(/[^a-zA-Z0-9]/g, "_")}`;

  return (
    <div className="mt-1.5">
      <Suspense fallback={<div className="text-neutral-500">Loading editor…</div>}>
        {diff ? (
          <DiffView height={height} base={base} original={original} modified={text} onMount={attach} />
        ) : (
          <Editor
            height={height}
            language="json"
            theme="vs-dark"
            path={`${base}.json`}
            value={text}
            onMount={attach}
            options={EDITOR_OPTIONS}
          />
        )}
      </Suspense>
      <div className="mt-1.5 flex items-center gap-2">
        <button
          className="rounded border border-neutral-600 px-2 py-0.5 hover:bg-neutral-800"
          onClick={() => {
            entry.reset();
            setDraft(null);
          }}
        >
          Reset
        </button>
        <span className={syntaxError || issues.length ? "text-orange-400" : "text-green-400"}>
          {syntaxError
            ? "invalid JSON · not applied"
            : issues.length
              ? `${issues.length} schema warning${issues.length > 1 ? "s" : ""} · not applied`
              : entry.schema
                ? "valid"
                : "no schema"}
        </span>
      </div>
      {issues.length > 0 && (
        <ul className="mt-1.5 list-disc pl-4 text-orange-400">
          {issues.map((issue, i) => (
            <li key={i}>{describe(issue)}</li>
          ))}
        </ul>
      )}
      {realLine}
      {!entry.reactive && (
        <div className="mt-1.5 text-neutral-500">ref: the app picks this up on its next render.</div>
      )}
    </div>
  );
}
