"use client";

import { useState } from "react";
import { useProxyEntries } from "use-proxy";
import { format } from "./format";

export function ProxyDevtools() {
  if (process.env.NODE_ENV === "production") return null;
  return <Panel />;
}

function Panel() {
  const entries = useProxyEntries();
  const [open, setOpen] = useState(true);

  return (
    <aside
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
              <li key={entry.id} style={{ padding: "8px 10px", borderTop: "1px solid #222" }}>
                <div>
                  <strong>{entry.label ?? entry.id}</strong>{" "}
                  <span style={{ color: entry.overridden ? "#f90" : "#6c6" }}>
                    {entry.overridden ? "overridden" : "proxied"}
                  </span>{" "}
                  <span style={{ color: "#888" }}>
                    {entry.reactive ? "state" : "ref"}
                    {entry.hasSchema ? " · schema" : ""}
                  </span>
                </div>
                <div style={{ wordBreak: "break-all" }}>{format(entry.value)}</div>
                {entry.overridden && (
                  <div style={{ color: "#888", wordBreak: "break-all" }}>real: {format(entry.proxied)}</div>
                )}
              </li>
            ))}
          </ul>
        ))}
    </aside>
  );
}
