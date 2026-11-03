"use client";

import { createRealtime, RealtimeProvider } from "@upstash/realtime/client";
import type { InferRealtimeEvents } from "@upstash/realtime";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { proxyStore, type ProxyEntry } from "use-proxy";
import type { realtime } from "@/server/realtime";
import { channelFor } from "@/shared/channel";
import { schemaToZodCode, toJsonSchema } from "./schema";

const ENDPOINT = "/api/use-proxy";
const SESSION_PARAM = "proxySession";
const HEARTBEAT_MS = 20_000;
const DEBOUNCE_MS = 150;
// Until WorkOS, every tab belongs to the same user.
const USER_ID = "dev";

const { useRealtime } = createRealtime<InferRealtimeEvents<typeof realtime>>();

/** The session id lives in the URL, so a link (or a duplicated tab) joins the same session. */
function sessionIdFromUrl(): string {
  const url = new URL(location.href);
  let id = url.searchParams.get(SESSION_PARAM);
  if (!id) {
    id = crypto.randomUUID().slice(0, 8);
    url.searchParams.set(SESSION_PARAM, id);
    history.replaceState(history.state, "", url);
  }
  return id;
}

/** JSON.stringify replacer for app state: keeps Maps, Sets, errors, functions and cycles readable instead of throwing. */
function replacer() {
  // The chain of objects being serialized, so a shared (not circular) reference is still written out in full.
  const ancestors: unknown[] = [];
  return function (this: unknown, _key: string, value: unknown) {
    if (typeof value === "bigint") return `${value}n`;
    if (typeof value === "function") return `[Function ${value.name || "anonymous"}]`;
    if (typeof value === "symbol") return value.toString();
    if (typeof value !== "object" || value === null) return value;
    while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) ancestors.pop();
    if (ancestors.includes(value)) return "[Circular]";
    ancestors.push(value);
    if (value instanceof Map) return { __type: "Map", entries: [...value.entries()] };
    if (value instanceof Set) return { __type: "Set", values: [...value.values()] };
    if (value instanceof Error) return { __type: "Error", name: value.name, message: value.message };
    return value;
  };
}

const post = (path: string, body: object) =>
  fetch(`${ENDPOINT}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body, replacer()),
  }).catch(() => {});

function describe(entry: ProxyEntry) {
  return {
    id: entry.id,
    reactive: entry.reactive,
    // An override is held, but only applies while the system is enabled.
    overridden: entry.overridden,
    proxied: entry.proxied,
    override: entry.overridden ? entry.override : undefined,
    value: entry.value,
    schema: entry.schema ? { zod: schemaToZodCode(entry.schema), jsonSchema: toJsonSchema(entry.schema) } : undefined,
  };
}

function find(id: unknown): ProxyEntry {
  const entries = proxyStore.getSnapshot();
  const entry = entries.find((candidate) => candidate.id === id);
  if (!entry) {
    const ids = entries.map((candidate) => candidate.id).join(", ") || "none mounted";
    throw new Error(`No proxy with id "${String(id)}". Mounted: ${ids}`);
  }
  return entry;
}

function run(method: string, params: Record<string, unknown>): unknown {
  switch (method) {
    case "set": {
      const entry = find(params.id);
      if (!proxyStore.isEnabled()) throw new Error("useProxy is turned off, so overrides can't be applied. Enable it first.");
      const result = entry.schema?.safeParse(params.value);
      if (result && !result.success) {
        return { applied: false, issues: result.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message })) };
      }
      return { applied: entry.setValue(params.value) };
    }
    case "reset":
      find(params.id).reset();
      return { reset: true };
    case "setEnabled":
      proxyStore.setEnabled(Boolean(params.enabled));
      return { enabled: proxyStore.isEnabled() };
    default:
      throw new Error(`Unknown method "${method}"`);
  }
}

function Sync() {
  const [sessionId] = useState(sessionIdFromUrl);
  // Overrides held before a reload that are waiting for their hook to mount again.
  const pending = useRef<Map<string, unknown> | null>(null);

  const flush = useCallback(() => {
    if (!pending.current) return;
    const entries = proxyStore.getSnapshot();
    const enabled = proxyStore.isEnabled();
    const restored = new Set<string>();
    for (const entry of entries) {
      if (enabled && pending.current.has(entry.id) && entry.setValue(pending.current.get(entry.id))) {
        pending.current.delete(entry.id);
        restored.add(entry.id);
      }
    }
    const proxies: Record<string, unknown> = {};
    const mocks: Record<string, unknown> = {};
    const cleared: string[] = [];
    for (const entry of entries) {
      proxies[entry.id] = describe(entry);
      if (entry.overridden) mocks[entry.id] = entry.override;
      // Not holding an override and nothing waiting to be restored: forget any stored one.
      else if (!pending.current.has(entry.id) && !restored.has(entry.id)) cleared.push(entry.id);
    }
    void post("sync", { sessionId, url: location.href, title: document.title, state: { proxies, enabled, mocks, cleared } });
  }, [sessionId]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(flush, DEBOUNCE_MS);
    };
    const unsubscribe = [proxyStore.subscribe(schedule), proxyStore.subscribeEnabled(schedule)];

    let cancelled = false;
    fetch(`${ENDPOINT}/sync?sessionId=${encodeURIComponent(sessionId)}`)
      .then((response) => (response.ok ? (response.json() as Promise<Record<string, unknown>>) : {}))
      .catch(() => ({}))
      .then((mocks) => {
        if (cancelled) return;
        pending.current = new Map(Object.entries(mocks));
        flush();
      });

    const heartbeat = setInterval(() => void post("sync", { sessionId, url: location.href, title: document.title }), HEARTBEAT_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearInterval(heartbeat);
      unsubscribe.forEach((off) => off());
    };
  }, [flush, sessionId]);

  useRealtime({
    channels: [channelFor(USER_ID, sessionId)],
    events: ["command"],
    onData: ({ data }) => {
      let reply: object;
      try {
        reply = { result: run(data.method, data.params) };
      } catch (error) {
        reply = { error: error instanceof Error ? error.message : String(error) };
      }
      void post("result", { commandId: data.commandId, ...reply });
    },
  });

  return null;
}

/** Mirrors this tab's proxied values to the cloud and applies commands from the MCP server. Renders nothing. */
export function ProxySync() {
  // The session id comes from the URL, so this can't render on the server.
  const client = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  if (!client) return null;
  return (
    <RealtimeProvider api={{ url: "/api/realtime" }}>
      <Sync />
    </RealtimeProvider>
  );
}
