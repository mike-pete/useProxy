"use client";

import { useEffect, useRef, useState } from "react";
import { useProxyEntries, type ProxyEntry } from "use-proxy";
import { clearHighlight, findElements, showHighlight } from "./highlight";
import { StateEditor } from "./state-editor";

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
      className="fixed right-3 bottom-3 z-[2147483647] max-h-[75vh] w-[640px] max-w-[calc(100vw-24px)] overflow-auto rounded-lg border border-neutral-800 bg-neutral-900 font-mono text-xs leading-snug text-neutral-200"
    >
      <button
        onClick={() => setOpen((o) => !o)}
        className="block w-full cursor-pointer px-2.5 py-2 text-left font-semibold"
      >
        useProxy ({entries.length}) {open ? "▾" : "▸"}
      </button>
      {open &&
        (entries.length === 0 ? (
          <p className="px-2.5 pb-2.5 text-neutral-500">No proxied values mounted.</p>
        ) : (
          <ul>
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
    <li className="border-t border-neutral-800 px-2.5 py-2">
      <div>
        <strong>{entry.label ?? entry.id}</strong>{" "}
        <span className={entry.overridden ? "text-orange-400" : "text-green-400"}>
          {entry.overridden ? "overridden" : "proxied"}
        </span>{" "}
        <span className="text-neutral-500">
          {entry.reactive ? "state" : "ref"}
          {entry.schema ? " · schema" : ""}
        </span>{" "}
        <button
          aria-label={`Highlight ${entry.label ?? entry.id}`}
          onMouseEnter={show}
          onMouseLeave={clearHighlight}
          onFocus={show}
          onBlur={clearHighlight}
          onClick={reveal}
          className="cursor-pointer text-sky-400"
        >
          ⌖ highlight
        </button>
        {noDom && <span className="text-neutral-500"> renders no DOM</span>}
      </div>
      <StateEditor entry={entry} />
    </li>
  );
}
