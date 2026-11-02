"use client";

import { useEffect, useRef, useState } from "react";
import { useProxyEntries, type ProxyEntry } from "use-proxy";
import { format } from "./format";
import { clearHighlight, findElements, showHighlight } from "./highlight";

export function ProxyDevtools() {
  if (process.env.NODE_ENV === "production") return null;
  return <Panel />;
}

function Panel() {
  const entries = useProxyEntries();
  const [open, setOpen] = useState(true);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => clearHighlight, []);

  return (
    <aside
      ref={panel}
      style={{
        position: "fixed",
        right: 12,
        bottom: 12,
        width: 340,
        maxHeight: "50vh",
        overflow: "auto",
        font: "12px/1.4 ui-monospace, monospace",
        background: "#111",
        color: "#eee",
        border: "1px solid #333",
        borderRadius: 8,
        zIndex: 2147483647,
      }}
    >
      <button
        onClick={() => setOpen((o) => !o)}
        style={{ all: "unset", display: "block", width: "100%", padding: "8px 10px", cursor: "pointer", fontWeight: 600 }}
      >
        useProxy ({entries.length}) {open ? "▾" : "▸"}
      </button>
      {open &&
        (entries.length === 0 ? (
          <p style={{ margin: 0, padding: "0 10px 10px", color: "#888" }}>No proxied values mounted.</p>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
            {entries.map((entry) => (
              <Row key={entry.id} entry={entry} panel={panel} />
            ))}
          </ul>
        ))}
    </aside>
  );
}

function Row({ entry, panel }: { entry: ProxyEntry; panel: React.RefObject<HTMLElement | null> }) {
  const [noDom, setNoDom] = useState(false);

  const resolve = () => (panel.current ? findElements(entry.id, panel.current) : []);

  const show = () => {
    const elements = resolve();
    setNoDom(elements.length === 0);
    showHighlight(elements);
  };

  const reveal = () => {
    const elements = resolve();
    setNoDom(elements.length === 0);
    elements[0]?.scrollIntoView({ block: "center", behavior: "smooth" });
    showHighlight(elements);
  };

  return (
    <li style={{ padding: "8px 10px", borderTop: "1px solid #222" }}>
      <div>
        <strong>{entry.label ?? entry.id}</strong>{" "}
        <span style={{ color: entry.overridden ? "#f90" : "#6c6" }}>
          {entry.overridden ? "overridden" : "proxied"}
        </span>{" "}
        <span style={{ color: "#888" }}>
          {entry.reactive ? "state" : "ref"}
          {entry.hasSchema ? " · schema" : ""}
        </span>{" "}
        <button
          aria-label={`Highlight ${entry.label ?? entry.id}`}
          onMouseEnter={show}
          onMouseLeave={clearHighlight}
          onFocus={show}
          onBlur={clearHighlight}
          onClick={reveal}
          style={{ all: "unset", cursor: "pointer", color: "#6af" }}
        >
          ⌖ highlight
        </button>
        {noDom && <span style={{ color: "#888" }}> renders no DOM</span>}
      </div>
      <div style={{ wordBreak: "break-all" }}>{format(entry.value)}</div>
      {entry.overridden && <div style={{ color: "#888", wordBreak: "break-all" }}>real: {format(entry.proxied)}</div>}
    </li>
  );
}
