"use client";

import { lazy, Suspense, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { OnMount } from "@monaco-editor/react";
import { findNodeAtLocation, parseTree, type Node } from "jsonc-parser";
import type { editor } from "monaco-editor";
import { useProxyEnabled, type ProxyEntry, type ProxyIssue } from "use-proxy";
import { format } from "./format";
import { schemaToZodCode, toJsonSchema } from "./schema";

const Editor = lazy(() => import("@monaco-editor/react"));

const MAX_EDITOR_HEIGHT = 400;
const MAX_CARD_WIDTH = 560;
// The card body's horizontal padding (px-3).
const CARD_PADDING = 24;

type Monaco = Parameters<OnMount>[1];

// Monaco takes every JSON schema at once, so the live ones are collected here and re-sent whenever one changes.
const jsonSchemas = new Map<string, { uri: string; fileMatch: string[]; schema: object }>();

interface JsonApi {
  jsonDefaults?: { setDiagnosticsOptions(options: object): void };
}

function syncJsonSchemas(monaco: Monaco) {
  // 0.55+ moved the JSON language service to a top-level `json` namespace; the CDN build may be either.
  const api = monaco as unknown as { json?: JsonApi; languages?: { json?: JsonApi } };
  const json = api.json ?? api.languages?.json;
  // Schema errors are left to the zod markers, which also cover refinements JSON Schema can't express.
  json?.jsonDefaults?.setDiagnosticsOptions({
    validate: true,
    schemaValidation: "ignore",
    enableSchemaRequest: false,
    schemas: [...jsonSchemas.values()],
  });
}

const EDITOR_OPTIONS: editor.IStandaloneEditorConstructionOptions = {
  minimap: { enabled: false },
  lineNumbers: "on",
  lineNumbersMinChars: 1,
  lineDecorationsWidth: 8,
  glyphMargin: false,
  padding: { top: 4, bottom: 4 },
  overviewRulerLanes: 0,
  hideCursorInOverviewRuler: true,
  overviewRulerBorder: false,
  folding: false,
  fontSize: 12,
  tabSize: 2,
  wordWrap: "on",
  scrollBeyondLastLine: false,
  // Let the wheel scroll the pane unless the editor itself has more to scroll.
  scrollbar: { alwaysConsumeMouseWheel: false },
  automaticLayout: true,
};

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

interface Filler {
  id: string;
  /** The last real line the zone follows, and how many numbered blank rows it draws. */
  after: number;
  lines: number;
}

/**
 * Continues the line numbers down the empty space below the text, so the editor reads as filling its area. The numbers
 * live in a view zone sized to exactly the leftover height, so they never add scroll and never touch the value.
 */
function fillWithLineNumbers(code: editor.ICodeEditor, monaco: Monaco) {
  const { EditorOption } = monaco.editor;
  const state: { filler: Filler | null } = { filler: null };

  const update = () => {
    const model = code.getModel();
    if (!model) return;
    const lineHeight = code.getOption(EditorOption.lineHeight);
    const { filler } = state;
    // The content height includes the zone's own, so take it out to see how much room the text leaves.
    const textHeight = code.getContentHeight() - (filler ? filler.lines * lineHeight : 0);
    const lines = Math.max(0, Math.floor((code.getLayoutInfo().height - textHeight) / lineHeight));
    const after = model.getLineCount();
    if (filler ? filler.lines === lines && filler.after === after : lines === 0) return;

    code.changeViewZones((accessor) => {
      if (filler) accessor.removeZone(filler.id);
      state.filler = null;
      if (lines === 0) return;
      const { fontFamily, fontSize } = code.getOption(EditorOption.fontInfo);
      const margin = document.createElement("div");
      Object.assign(margin.style, { color: "#858585", fontFamily, fontSize: `${fontSize}px`, lineHeight: `${lineHeight}px`, userSelect: "none" });
      for (let i = 1; i <= lines; i++) {
        const row = document.createElement("div");
        row.textContent = String(after + i);
        margin.append(row);
      }
      const id = accessor.addZone({ afterLineNumber: after, heightInPx: lines * lineHeight, domNode: document.createElement("div"), marginDomNode: margin });
      state.filler = { id, after, lines };
    });
  };

  code.onDidContentSizeChange(update);
  code.onDidLayoutChange(update);
  update();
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

// The zod card is TypeScript, and Monaco would flag `z` as undefined.
function quietTypescript(monaco: Monaco) {
  const api = monaco as unknown as { typescript?: TsApi; languages?: { typescript?: TsApi } };
  const ts = api.typescript ?? api.languages?.typescript;
  ts?.typescriptDefaults?.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: true });
}

interface TsApi {
  typescriptDefaults?: { setDiagnosticsOptions(options: object): void };
}

const READ_ONLY_OPTIONS: editor.IStandaloneEditorConstructionOptions = {
  ...EDITOR_OPTIONS,
  readOnly: true,
  wordWrap: "off",
  domReadOnly: true,
  renderLineHighlight: "none",
  contextmenu: false,
  scrollbar: { vertical: "auto", horizontal: "hidden", verticalScrollbarSize: 8, alwaysConsumeMouseWheel: false },
};

/** Read-only, syntax-highlighted code that fills its container and reports how wide its content wants to be. */
function CodeView({ value, language, onWidth }: { value: string; language: string; onWidth: (width: number) => void }) {
  const [height, setHeight] = useState(20);
  return (
    <Editor
      height={height}
      language={language}
      theme="vs-dark"
      value={value}
      beforeMount={quietTypescript}
      onMount={(code) => {
        const fit = () => {
          const { contentLeft, verticalScrollbarWidth } = code.getLayoutInfo();
          onWidth(Math.min(contentLeft + code.getContentWidth() + verticalScrollbarWidth, MAX_CARD_WIDTH));
          setHeight(Math.min(code.getContentHeight(), MAX_EDITOR_HEIGHT));
        };
        code.onDidContentSizeChange(fit);
        fit();
      }}
      options={READ_ONLY_OPTIONS}
    />
  );
}

/** One half of the info card. `width` is its content's natural width, which it won't shrink below (except to fit its row). */
function Section({ title, width, children }: { title: string; width: number; children: ReactNode }) {
  return (
    <div
      style={{ "--section-width": `${width + CARD_PADDING}px` } as React.CSSProperties}
      className="min-w-[min(var(--section-width),100%)] flex-1 bg-neutral-800 @3xl:min-w-(--section-width)"
    >
      <h3 className="px-3 pt-3 pb-1 text-neutral-500">{title}</h3>
      <div className="px-3 pb-2">{children}</div>
    </div>
  );
}

/**
 * The real value and the zod schema, as one card with a divider (the 1px gap between sections, so it follows them when
 * they wrap). Beside the editor the sections stack at the wider one's width. Below it they share the row, each growing
 * from its natural width, so they come out even unless one's contents are much wider, and wrap if they don't fit.
 */
function InfoCard({ entry }: { entry: ProxyEntry }) {
  const [widths, setWidths] = useState({ real: 0, schema: 0 });
  const zodCode = useMemo(() => schemaToZodCode(entry.schema), [entry.schema]);
  const realJson = isPlainJson(entry.proxied);

  // Monaco's theme is global and the editable editor needs vs-dark, so the card recolors it by CSS. The card clips its
  // corners without becoming a scroll container (overflow-hidden would let it shrink below its content and hide the rest).
  return (
    <Suspense fallback={null}>
      <section className="mt-auto flex min-h-min flex-wrap gap-px overflow-clip rounded-md border border-neutral-700 bg-neutral-700 @3xl:mt-0 @3xl:shrink-0 @3xl:flex-col @3xl:flex-nowrap [&_.margin]:bg-neutral-800! [&_.monaco-editor]:bg-neutral-800! [&_.monaco-editor-background]:bg-neutral-800!">
        <Section title="Real value" width={widths.real}>
          <CodeView
            value={realJson ? JSON.stringify(entry.proxied, null, 2) : format(entry.proxied)}
            language={realJson ? "json" : "plaintext"}
            onWidth={(real) => setWidths((current) => (current.real === real ? current : { ...current, real }))}
          />
        </Section>
        <Section title="Zod schema" width={widths.schema}>
          {zodCode ? (
            <CodeView
              value={zodCode}
              language="typescript"
              onWidth={(schema) => setWidths((current) => (current.schema === schema ? current : { ...current, schema }))}
            />
          ) : (
            <p className="py-2 text-neutral-500">{entry.schema ? "Not a zod v4 schema" : "No schema"}</p>
          )}
        </Section>
      </section>
    </Suspense>
  );
}

export function StateEditor({ entry }: { entry: ProxyEntry }) {
  const enabled = useProxyEnabled();
  const options = useMemo(() => ({ ...EDITOR_OPTIONS, readOnly: !enabled }), [enabled]);
  // The held override stays visible while the system is off, even though the hook isn't returning it.
  const shown = entry.overridden ? entry.override : entry.proxied;
  const editable = useMemo(() => isPlainJson(shown), [shown]);
  const external = useMemo(() => (editable ? JSON.stringify(shown, null, 2) : ""), [editable, shown]);

  // null follows the live value; a string is the user's unsent edit.
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null && draft === external) setDraft(null);

  const [instance, setInstance] = useState<editor.ICodeEditor | null>(null);
  const monaco = useRef<Monaco | null>(null);

  const text = draft ?? external;

  // The value React last pushed into the editor, so its own updates aren't mistaken for typing.
  const textRef = useRef(text);
  const entryRef = useRef(entry);
  useLayoutEffect(() => {
    textRef.current = text;
    entryRef.current = entry;
  });

  const jsonSchema = useMemo(() => toJsonSchema(entry.schema), [entry.schema]);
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

  // Gives the editor key completion and hover docs from the schema.
  useEffect(() => {
    const model = instance?.getModel();
    if (!monaco.current || !model || !jsonSchema) return;
    const uri = model.uri.toString();
    jsonSchemas.set(uri, { uri: `${uri}#schema`, fileMatch: [uri], schema: jsonSchema });
    syncJsonSchemas(monaco.current);
    const instanceMonaco = monaco.current;
    return () => {
      jsonSchemas.delete(uri);
      syncJsonSchemas(instanceMonaco);
    };
  }, [instance, jsonSchema]);

  const attach = (code: editor.ICodeEditor, instanceMonaco: Parameters<OnMount>[1]) => {
    monaco.current = instanceMonaco;
    code.onDidChangeModelContent(() => {
      const value = code.getValue();
      if (value === textRef.current) return;
      setDraft(value);
      // Valid input goes straight to the app; invalid input stays a draft until it passes.
      const { parsed, syntaxError, issues } = validate(value, entryRef.current.schema);
      if (!syntaxError && issues.length === 0) entryRef.current.setValue(parsed);
    });
    fillWithLineNumbers(code, instanceMonaco);
    setInstance(code);
  };

  // The line above the editor: the value's state, with Reset beside it once there's an override to undo.
  const label = (
    <div className="flex items-center gap-3">
      <span className={entry.overridden ? "text-orange-400" : "text-green-400"}>current value</span>
      {editable && (
        <button
          className="rounded border border-neutral-600 px-2 py-0.5 hover:bg-neutral-800"
          onClick={() => {
            entry.reset();
            setDraft(null);
          }}
        >
          Reset
        </button>
      )}
    </div>
  );

  // The editor and its notes go on the left, the card on the right; in a narrow tab the card drops below.
  const layout = (main: ReactNode) => (
    <div className="@container flex h-full flex-col">
      {label}
      <div className="mt-2 flex min-h-0 flex-1 flex-col gap-4 @3xl:flex-row">
        <div className="flex min-h-20 min-w-0 flex-1 flex-col">{main}</div>
        <InfoCard entry={entry} />
      </div>
    </div>
  );

  if (!editable) {
    return layout(
      <div className="text-neutral-500">
        Read-only: this value has types JSON can&apos;t represent (functions, Dates, Maps, undefined, cycles…).
        <div className="break-all text-neutral-200">{format(shown)}</div>
      </div>,
    );
  }

  const base = `use-proxy/${encodeURIComponent(entry.id)}`;

  return layout(
    <>
      <Suspense fallback={<div className="text-neutral-500">Loading editor…</div>}>
        <div className="min-h-16 flex-1 [&_.margin]:bg-neutral-950! [&_.monaco-editor]:bg-neutral-950! [&_.monaco-editor-background]:bg-neutral-950!">
          <Editor height="100%" language="json" theme="vs-dark" path={`${base}.json`} value={text} onMount={attach} options={options} />
        </div>
      </Suspense>
      {(!enabled || syntaxError || issues.length > 0) && (
        <div className="mt-3 text-orange-400">
          {!enabled
            ? "useProxy is off · read-only"
            : syntaxError
              ? "invalid JSON · not applied"
              : `${issues.length} schema warning${issues.length > 1 ? "s" : ""} · not applied`}
        </div>
      )}
      {issues.length > 0 && (
        <ul className="mt-3 list-disc pl-4 text-orange-400">
          {issues.map((issue, i) => (
            <li key={i}>{describe(issue)}</li>
          ))}
        </ul>
      )}
      {!entry.reactive && <div className="mt-3 text-neutral-500">ref: the app picks this up on its next render.</div>}
    </>,
  );
}
