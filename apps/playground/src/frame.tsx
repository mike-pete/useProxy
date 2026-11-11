import { lazy, Suspense, type ReactNode } from "react";
import { proxyStore, useProxyConnected, useProxyEnabled, useProxyEntries, type ProxyEntry } from "@mike.pete/useproxy";
import { Pill } from "./ui";

// Monaco is large, so it loads after the page has painted.
const DiffEditor = lazy(() => import("@monaco-editor/react").then((module) => ({ default: module.DiffEditor })));

/** A box with a title bar. `bar` fills the strip, after the window dots if `dots` is set. */
function Window({ bar, dots = false, children }: { bar: ReactNode; dots?: boolean; children: ReactNode }) {
  return (
    <div className="brut flex h-full min-h-0 flex-col overflow-hidden bg-surface">
      <div className="flex items-center gap-3 border-b-2 border-paper bg-raised px-3 py-2">
        {dots && (
          <span className="flex gap-1.5" aria-hidden>
            <i className="size-2.5 rounded-full bg-third" />
            <i className="size-2.5 rounded-full bg-accent" />
            <i className="size-2.5 rounded-full bg-second" />
          </span>
        )}
        {bar}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}

/** Dresses the example app up as a page in a browser. */
export function BrowserFrame({ children }: { children: ReactNode }) {
  return (
    <Window dots bar={<span className="min-w-0 flex-1 truncate rounded border-2 border-paper/30 bg-ink/50 px-3 py-0.5 font-mono text-xs text-paper/70">https://my-app.dev/profile</span>}>
      {children}
    </Window>
  );
}

/** Turns every mock on or off. Overrides are kept while it is off. */
function MockSwitch() {
  const enabled = useProxyEnabled();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label="Apply mocks"
      onClick={() => proxyStore.setEnabled(!enabled)}
      className={`flex h-5 w-9 shrink-0 items-center rounded-md border-2 border-paper p-0.5 ${enabled ? "justify-end bg-second" : "justify-start bg-ink/50"}`}
    >
      <i className={`size-2.5 rounded-sm ${enabled ? "bg-ink" : "bg-paper/60"}`} />
    </button>
  );
}

const json = (entries: readonly ProxyEntry[], pick: (entry: ProxyEntry) => unknown) => JSON.stringify(Object.fromEntries(entries.map((entry) => [entry.id, pick(entry)])), null, 2);

/** Every proxied value as JSON: what the page really has, with what it shows now laid over it as a stacked diff. */
export function StateEditor() {
  const entries = useProxyEntries();
  const enabled = useProxyEnabled();
  const connected = useProxyConnected();
  const mocked = entries.some((entry) => entry.overridden);

  return (
    <Window
      bar={
        <div className="flex min-w-0 flex-1 items-center justify-between">
          <span className="font-mono text-xs text-paper/70">application state</span>
          <div className="flex items-center gap-2">
            {mocked && enabled && <Pill>mocked</Pill>}
            <span tabIndex={0} className="group relative flex size-4 items-center justify-center outline-none">
              <i className={`size-2.5 rounded-full border-2 border-paper ${connected ? "bg-second" : ""}`} />
              <span
                role="tooltip"
                className="pointer-events-none absolute top-full right-0 z-10 mt-2 hidden rounded-md border-2 border-paper bg-ink px-2 py-1 font-mono text-xs whitespace-nowrap text-paper group-hover:block group-focus-visible:block"
              >
                {connected ? "Connected to the server" : "Not connected to a server"}
              </span>
            </span>
            {(mocked || connected) && <MockSwitch />}
          </div>
        </div>
      }
    >
      <Suspense fallback={<div className="p-4 font-mono text-xs text-paper/50">Loading editor…</div>}>
        <DiffEditor
          height="100%"
          language="json"
          original={json(entries, (entry) => entry.proxied)}
          modified={json(entries, (entry) => entry.value)}
          theme="useproxy"
          onMount={(editor) => editor.getOriginalEditor().updateOptions({ lineNumbers: "off" })}
          beforeMount={(monaco) =>
            monaco.editor.defineTheme("useproxy", {
              base: "vs-dark",
              inherit: true,
              rules: [],
              colors: { "editor.background": "#1d1b24", "editorLineNumber.foreground": "#6b6878" },
            })
          }
          options={{
            readOnly: true,
            domReadOnly: true,
            renderSideBySide: false,
            renderOverviewRuler: false,
            enableSplitViewResizing: false,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            fontFamily: '"Space Mono", ui-monospace, monospace',
            fontSize: 12,
            lineNumbersMinChars: 3,
            padding: { top: 12, bottom: 12 },
            renderLineHighlight: "none",
            folding: false,
            scrollbar: { vertical: "visible", verticalScrollbarSize: 14, useShadows: false, alwaysConsumeMouseWheel: false },
          }}
        />
      </Suspense>
    </Window>
  );
}
