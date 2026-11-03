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
// State is reported at most this often, and only when it changed.
const THROTTLE_MS = 400;
// A command older than this was given up on by the caller (it may have been queued while the tab was disconnected).
const MAX_COMMAND_AGE_MS = 15_000;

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

export type SyncStatus = "connecting" | "connected" | "signed-out";

function Sync({ onStatus }: { onStatus: (status: SyncStatus) => void }) {
  const [sessionId] = useState(sessionIdFromUrl);
  // Known once the server has confirmed who is signed in.
  const [userId, setUserId] = useState<string | null>(null);
  const ready = useRef(false);
  // Server clock minus this one, so command ages aren't thrown off by a skewed clock.
  const skew = useRef(0);
  // The overrides stored for this session. A hook without one gets it back (after a reload or a remount) until it is reset.
  const stored = useRef(new Map<string, unknown>());
  // The last override written to the server for each id, as JSON, so only changes are sent.
  const sent = useRef(new Map<string, string>());
  // Which hook instance held each override: the same instance letting go is a reset, a new instance is a remount.
  const holder = useRef(new Map<string, string>());
  const lastState = useRef("");

  const flush = useCallback(() => {
    if (!ready.current) return;
    const entries = proxyStore.getSnapshot();
    const enabled = proxyStore.isEnabled();
    const mocks: Record<string, unknown> = {};
    const cleared: string[] = [];
    const forget = (id: string) => {
      holder.current.delete(id);
      stored.current.delete(id);
      sent.current.delete(id);
      cleared.push(id);
    };

    for (const entry of entries) {
      if (entry.overridden) {
        holder.current.set(entry.id, entry.instanceId);
        const json = JSON.stringify(entry.override, replacer());
        if (sent.current.get(entry.id) !== json) {
          sent.current.set(entry.id, json);
          stored.current.set(entry.id, entry.override);
          mocks[entry.id] = entry.override;
        }
      } else if (holder.current.get(entry.id) === entry.instanceId) {
        forget(entry.id);
      } else if (enabled && stored.current.has(entry.id) && !entry.setValue(stored.current.get(entry.id))) {
        // The saved value no longer passes the schema.
        forget(entry.id);
      }
    }

    const proxies: Record<string, unknown> = {};
    for (const entry of entries) proxies[entry.id] = describe(entry);
    const snapshot = JSON.stringify({ proxies, enabled }, replacer());
    if (snapshot === lastState.current && Object.keys(mocks).length === 0 && cleared.length === 0) return;
    lastState.current = snapshot;
    void post("sync", { sessionId, state: { proxies, enabled, mocks, cleared } });
  }, [sessionId]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        flush();
      }, THROTTLE_MS);
    };
    const unsubscribe = [proxyStore.subscribe(schedule), proxyStore.subscribeEnabled(schedule)];

    let cancelled = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const beat = () => void post("sync", { sessionId, url: location.href, title: document.title });

    (async () => {
      const response = await fetch(`${ENDPOINT}/sync?sessionId=${encodeURIComponent(sessionId)}`).catch(() => null);
      if (cancelled || !response) return;
      if (response.status === 401) return onStatus("signed-out");
      if (!response.ok) return;
      const body = (await response.json()) as { userId: string; mocks: Record<string, unknown> };
      if (cancelled) return;

      const serverTime = Date.parse(response.headers.get("date") ?? "");
      skew.current = Number.isNaN(serverTime) ? 0 : serverTime - Date.now();
      for (const [id, value] of Object.entries(body.mocks)) {
        stored.current.set(id, value);
        sent.current.set(id, JSON.stringify(value, replacer()));
      }
      ready.current = true;
      onStatus("connected");
      setUserId(body.userId);
      beat();
      heartbeat = setInterval(beat, HEARTBEAT_MS);
      flush();
    })();

    return () => {
      cancelled = true;
      ready.current = false;
      clearTimeout(timer);
      clearInterval(heartbeat);
      unsubscribe.forEach((off) => off());
    };
  }, [flush, onStatus, sessionId]);

  useRealtime({
    channels: [userId ? channelFor(userId, sessionId) : undefined],
    events: ["command"],
    onData: ({ data }) => {
      if (Date.now() + skew.current - data.issuedAt > MAX_COMMAND_AGE_MS) return;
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
export function ProxySync({ onStatus }: { onStatus: (status: SyncStatus) => void }) {
  // The session id comes from the URL, so this can't render on the server.
  const client = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  if (!client) return null;
  return (
    <RealtimeProvider api={{ url: "/api/realtime" }}>
      <Sync onStatus={onStatus} />
    </RealtimeProvider>
  );
}
