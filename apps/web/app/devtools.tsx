"use client";

import { DockviewReact, type DockviewApi, DockviewDefaultTab, type IDockviewPanelHeaderProps, type IDockviewPanelProps } from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { proxyStore, useProxyEnabled, useProxyEntries, type ProxyEntry } from "use-proxy";
import { isDevtoolsOpen, setDevtoolsOpen, useDevtoolsOpen } from "./devtools-open";
import { clearHighlight, findElements, showHighlight } from "./highlight";
import type { SyncStatus } from "./proxy-sync";
import { StateEditor } from "./state-editor";
import { type Dock, dockOf, dockRect, dockSize, type Edge, fit, GAP, type Rect, resized } from "./window-rect";

// It reads the session id from the URL, so it only runs in the browser.
const ProxySync = dynamic(() => import("./proxy-sync").then((module) => module.ProxySync), { ssr: false });

export function ProxyDevtools() {
  const [status, setStatus] = useState<SyncStatus>("connecting");
  return (
    <>
      <ProxySync onStatus={setStatus} />
      <Panel status={status} />
    </>
  );
}

const COMPONENTS = { entry: EntryPanel };

/** Drag to resize the sidebar: `value` follows the pointer along x. */
function SidebarHandle({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (next: number) => void }) {
  const start = useRef({ pointer: 0, value: 0 });
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      className="w-1 shrink-0 cursor-col-resize touch-none bg-neutral-800 transition-colors hover:bg-sky-500 active:bg-sky-500"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { pointer: e.clientX, value };
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        onChange(Math.min(max, Math.max(min, start.current.value + e.clientX - start.current.pointer)));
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

/** Chrome-style dock toggle: a window outline with the docked side filled in. */
function DockButton({ side, active, onClick }: { side: Dock; active: boolean; onClick: () => void }) {
  return (
    <button
      aria-label={`Dock to ${side}`}
      aria-pressed={active}
      onClick={onClick}
      className={`mr-1 cursor-pointer rounded p-1 hover:bg-neutral-800 ${active ? "text-sky-400" : "text-neutral-500 hover:text-neutral-200"}`}
    >
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.2">
        <rect x="1.5" y="1.5" width="11" height="11" rx="1.5" />
        {side === "bottom" ? <rect x="1.5" y="8" width="11" height="4.5" fill="currentColor" /> : <rect x="8" y="1.5" width="4.5" height="11" fill="currentColor" />}
      </svg>
    </button>
  );
}

const EDGES: { edge: Edge; className: string }[] = [
  { edge: "n", className: "inset-x-3 top-0 h-1.5 cursor-ns-resize" },
  { edge: "s", className: "inset-x-3 bottom-0 h-1.5 cursor-ns-resize" },
  { edge: "w", className: "inset-y-3 left-0 w-1.5 cursor-ew-resize" },
  { edge: "e", className: "inset-y-3 right-0 w-1.5 cursor-ew-resize" },
  { edge: "nw", className: "top-0 left-0 size-3 cursor-nwse-resize" },
  { edge: "se", className: "right-0 bottom-0 size-3 cursor-nwse-resize" },
  { edge: "ne", className: "top-0 right-0 size-3 cursor-nesw-resize" },
  { edge: "sw", className: "bottom-0 left-0 size-3 cursor-nesw-resize" },
];

/** Turns a pointer drag on a window edge or corner into a new window rect. */
function Grip({
  rect,
  apply,
  onChange,
  className,
}: {
  rect: Rect;
  apply: (start: Rect, dx: number, dy: number) => Rect;
  onChange: (next: Rect) => void;
  className: string;
}) {
  const start = useRef<{ x: number; y: number; rect: Rect } | null>(null);
  return (
    <div
      className={`touch-none ${className}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY, rect };
      }}
      onPointerMove={(e) => {
        const from = start.current;
        if (!from || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        onChange(apply(from.rect, e.clientX - from.x, e.clientY - from.y));
      }}
      onPointerUp={() => {
        start.current = null;
      }}
    />
  );
}

function Panel({ status }: { status: SyncStatus }) {
  const entries = useProxyEntries();
  const enabled = useProxyEnabled();
  const open = useDevtoolsOpen();
  const [api, setApi] = useState<DockviewApi | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [dock, setDock] = useState<Dock | null>(null);
  // The size each dock had when it was last left, so switching back restores it.
  const dockSizes = useRef<Partial<Record<Dock, number>>>({});
  const [sidebarWidth, setSidebarWidth] = useState(176);
  const [active, setActive] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => clearHighlight, []);

  // Ctrl+` toggles the window. Cmd+K and friends are taken by the sites this runs on.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === "Backquote") {
        e.preventDefault();
        setDevtoolsOpen(!isDevtoolsOpen());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // The window is placed the first time it opens, and kept inside the viewport after that.
  if (open && !rect) {
    setRect(dockRect("bottom"));
    setDock("bottom");
  }
  useEffect(() => {
    const onResize = () => setRect((current) => current && (dock ? dockRect(dock, dockSize(dock, current)) : fit(current)));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [dock]);

  // A bottom dock takes its height out of the page so the end stays reachable. A right dock just covers the content.
  const bottomSize = open && rect && dock === "bottom" ? rect.h : 0;
  useEffect(() => {
    if (!bottomSize) return;
    document.body.style.paddingBottom = `${bottomSize + 2 * GAP}px`;
    return () => {
      document.body.style.paddingBottom = "";
    };
  }, [bottomSize]);

  // Moving or resizing keeps the dock only if the window still fills that side.
  const place = (next: Rect) => {
    setRect(next);
    setDock(dockOf(next));
  };
  const dockTo = (side: Dock) => {
    if (!rect || side === dock) return;
    if (dock) dockSizes.current[dock] = dockSize(dock, rect);
    place(dockRect(side, dockSizes.current[side]));
  };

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

  // The first time the window opens, show one value's editor so it isn't empty.
  const opened = useRef(false);
  useEffect(() => {
    if (!open || !api || !entries[0] || opened.current) return;
    opened.current = true;
    openEntry(entries[0]);
  });

  return (
    <aside
      ref={panel}
      hidden={!open || !rect}
      style={rect ? { left: rect.x, top: rect.y, width: rect.w, height: rect.h } : undefined}
      className="fixed z-[2147483647] flex overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900 font-mono text-xs leading-snug text-neutral-200 shadow-2xl shadow-black/60 [&[hidden]]:hidden"
    >
      {rect &&
        EDGES.map(({ edge, className }) => (
          <Grip key={edge} rect={rect} onChange={place} apply={(start, dx, dy) => resized(start, edge, dx, dy)} className={`absolute z-10 ${className}`} />
        ))}
      <button
        aria-label="Close"
        onClick={() => setDevtoolsOpen(false)}
        className="absolute top-1 right-2 z-20 cursor-pointer rounded px-1.5 text-base text-neutral-500 hover:bg-neutral-800 hover:text-neutral-100"
      >
        ×
      </button>
      <div className="flex min-h-0 flex-1">
        <div className="flex shrink-0 flex-col overflow-hidden" style={{ width: sidebarWidth }}>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-neutral-800 px-3 py-2">
            <button
              role="switch"
              aria-checked={enabled}
              aria-label="Enable useProxy"
              onClick={() => proxyStore.setEnabled(!enabled)}
              className="flex cursor-pointer items-center"
            >
              <span className={`flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${enabled ? "bg-green-500" : "bg-neutral-600"}`}>
                <span className={`size-3 rounded-full bg-white transition-transform ${enabled ? "translate-x-3" : ""}`} />
              </span>
            </button>
            <span className="flex">
              <DockButton side="bottom" active={dock === "bottom"} onClick={() => dockTo("bottom")} />
              <DockButton side="right" active={dock === "right"} onClick={() => dockTo("right")} />
            </span>
          </div>
          <ul className="min-h-0 flex-1 overflow-auto">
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
          {status === "signed-out" && (
            // A normal link, so navigating (not prefetching) starts sign-in.
            <a href="/sign-in" className="border-t border-neutral-800 px-3 py-2 text-orange-400 underline">
              Sign in to connect an LLM
            </a>
          )}
        </div>
        <SidebarHandle value={sidebarWidth} min={128} max={480} onChange={setSidebarWidth} />
        <div className="relative min-w-0 flex-1">
          <div className="absolute inset-0">
            <DockviewReact
              className="dockview-theme-dark use-proxy-tabs"
              components={COMPONENTS}
              defaultTabComponent={EntryTab}
              onReady={(event) => setApi(event.api)}
            />
          </div>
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
      <StateEditor entry={entry} />
    </div>
  );
}
