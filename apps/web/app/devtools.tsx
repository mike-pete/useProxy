"use client";

import { DockviewReact, type DockviewApi, DockviewDefaultTab, type IDockviewPanelHeaderProps, type IDockviewPanelProps } from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { proxyStore, useProxyEnabled, useProxyEntries, type ProxyEntry } from "use-proxy";
import { clearHighlight, findElements, showHighlight } from "./highlight";
import type { SyncStatus } from "./proxy-sync";
import { StateEditor } from "./state-editor";

// It reads the session id from the URL, so it only runs in the browser.
const ProxySync = dynamic(() => import("./proxy-sync").then((module) => module.ProxySync), { ssr: false });

export function ProxyDevtools() {
  if (process.env.NODE_ENV === "production") return null;
  return <Devtools />;
}

function Devtools() {
  const [status, setStatus] = useState<SyncStatus>("connecting");
  return (
    <>
      <ProxySync onStatus={setStatus} />
      <Panel status={status} />
    </>
  );
}

const COMPONENTS = { entry: EntryPanel };

/** Drag to resize: `value` follows the pointer along `axis` (`invert` for handles on the leading edge of what they size). */
function ResizeHandle({
  axis,
  invert = false,
  value,
  min,
  max,
  onChange,
  className,
}: {
  axis: "x" | "y";
  invert?: boolean;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
  className: string;
}) {
  const start = useRef({ pointer: 0, value: 0 });
  const position = (e: React.PointerEvent) => (axis === "x" ? e.clientX : e.clientY);
  return (
    <div
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      className={`shrink-0 touch-none bg-neutral-800 transition-colors hover:bg-sky-500 active:bg-sky-500 ${className}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { pointer: position(e), value };
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const delta = (position(e) - start.current.pointer) * (invert ? -1 : 1);
        onChange(Math.min(max, Math.max(min, start.current.value + delta)));
      }}
    />
  );
}

function EntryTab(props: IDockviewPanelHeaderProps<{ id: string; panel: React.RefObject<HTMLElement | null> }>) {
  const { id, panel } = props.params;
  const show = () => {
    const instanceId = proxyStore.getSnapshot().find((entry) => entry.id === id)?.instanceId;
    if (panel.current && instanceId) showHighlight(findElements(instanceId, panel.current));
  };
  // A tab closed under the pointer never sees mouseleave.
  useEffect(() => clearHighlight, []);
  return <DockviewDefaultTab {...props} onMouseEnter={show} onMouseLeave={clearHighlight} />;
}

function Panel({ status }: { status: SyncStatus }) {
  const entries = useProxyEntries();
  const enabled = useProxyEnabled();
  const [open, setOpen] = useState(true);
  const [api, setApi] = useState<DockviewApi | null>(null);
  const [height, setHeight] = useState(360);
  const [sidebarWidth, setSidebarWidth] = useState(176);
  const [active, setActive] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => clearHighlight, []);

  useEffect(() => {
    if (!api) return;
    const sub = api.onDidActivePanelChange((event) => setActive(event.panel?.id ?? null));
    return () => sub.dispose();
  }, [api]);

  const highlight = (entry: ProxyEntry) => showHighlight(panel.current ? findElements(entry.instanceId, panel.current) : []);

  // Open the entry's tab on the right, or focus it if it's already open.
  const openEntry = (entry: ProxyEntry) => {
    const existing = api?.getPanel(entry.id);
    if (existing) existing.api.setActive();
    else api?.addPanel({ id: entry.id, component: "entry", title: entry.id, params: { id: entry.id, panel } });
  };

  return (
    <aside
      ref={panel}
      className="sticky bottom-0 z-[2147483647] mt-auto flex w-full flex-col overflow-hidden border-t border-neutral-800 bg-neutral-900 font-mono text-xs leading-snug text-neutral-200"
    >
      {open && (
        <ResizeHandle
          axis="y"
          invert
          value={height}
          min={160}
          max={typeof window === "undefined" ? 800 : window.innerHeight - 80}
          onChange={setHeight}
          className="h-1 cursor-row-resize"
        />
      )}
      <div className="flex items-center">
        <button
          onClick={() => setOpen((o) => !o)}
          className="block flex-1 cursor-pointer px-2.5 py-2 text-left font-semibold"
        >
          useProxy ({entries.length}) {open ? "▾" : "▸"}
        </button>
        {status === "signed-out" && (
          // A normal link, so navigating (not prefetching) starts sign-in.
          <a href="/sign-in" className="mr-3 text-orange-400 underline">
            Sign in to connect an LLM
          </a>
        )}
        <button
          role="switch"
          aria-checked={enabled}
          aria-label="Enable useProxy"
          onClick={() => proxyStore.setEnabled(!enabled)}
          className="mr-2.5 flex cursor-pointer items-center gap-2 text-neutral-400"
        >
          {enabled ? "on" : "off"}
          <span className={`flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${enabled ? "bg-green-500" : "bg-neutral-600"}`}>
            <span className={`size-3 rounded-full bg-white transition-transform ${enabled ? "translate-x-3" : ""}`} />
          </span>
        </button>
      </div>
      <div className={open ? "flex border-t border-neutral-800" : "hidden"} style={{ height }}>
        <ul className="shrink-0 overflow-auto" style={{ width: sidebarWidth }}>
          {entries.length === 0 && <li className="px-3 py-2 text-neutral-500">No proxied values mounted.</li>}
          {entries.map((entry) => (
            <li key={entry.id}>
              <button
                onClick={() => openEntry(entry)}
                onMouseEnter={() => highlight(entry)}
                onMouseLeave={clearHighlight}
                onFocus={() => highlight(entry)}
                onBlur={clearHighlight}
                className={`flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left hover:bg-neutral-800 ${active === entry.id ? "bg-neutral-800" : ""}`}
              >
                <span className={`size-1.5 shrink-0 rounded-full ${entry.overridden ? "bg-orange-400" : "bg-green-400"}`} />
                <span className="truncate">{entry.id}</span>
              </button>
            </li>
          ))}
        </ul>
        <ResizeHandle axis="x" value={sidebarWidth} min={96} max={480} onChange={setSidebarWidth} className="w-1 cursor-col-resize" />
        <div className="min-w-0 flex-1">
          <DockviewReact
            className="dockview-theme-dark"
            components={COMPONENTS}
            defaultTabComponent={EntryTab}
            onReady={(event) => setApi(event.api)}
          />
        </div>
      </div>
    </aside>
  );
}

function EntryPanel({ params }: IDockviewPanelProps<{ id: string; panel: React.RefObject<HTMLElement | null> }>) {
  const entry = useProxyEntries().find((e) => e.id === params.id);
  if (!entry) return <p className="p-4 text-neutral-500">Unmounted.</p>;
  return <Row entry={entry} />;
}

function Row({ entry }: { entry: ProxyEntry }) {
  return (
    <div className="h-full overflow-auto p-4">
      <div>
        <span className={entry.overridden ? "text-orange-400" : "text-green-400"}>
          {entry.overridden ? "overridden" : "proxied"}
        </span>{" "}
        <span className="text-neutral-500">
          {entry.reactive ? "state" : "ref"}
        </span>
      </div>
      <StateEditor entry={entry} />
    </div>
  );
}
