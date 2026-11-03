"use client";

import { createRealtime, RealtimeProvider } from "@upstash/realtime/client";
import type { InferRealtimeEvents } from "@upstash/realtime";
import { useCallback, useEffect, useRef, useState } from "react";
import { proxyStore, type Override } from "use-proxy";
import type { realtime } from "@/server/realtime";
import { channelFor } from "@/shared/channel";
import { bootstrapSchema, type MocksEvent } from "@/shared/sync";
import { describe, replacer } from "./proxy-describe";

const ENDPOINT = "/api/use-proxy";
const SESSION_PARAM = "proxySession";
const HEARTBEAT_MS = 20_000;
// State is reported at most this often, and only when it changed.
const THROTTLE_MS = 400;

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

const entryById = (id: string) => proxyStore.getSnapshot().find((candidate) => candidate.id === id);

const toJson = (value: unknown) => JSON.stringify(value, replacer());

/** Reports whether the server took it. */
const post = (path: string, body: object) =>
  fetch(`${ENDPOINT}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body, replacer()),
  }).then(
    (response) => response.ok,
    () => false,
  );

/** What the server last confirmed this tab has reported. */
interface Confirmed {
  /** The mirrored entries and enabled flag, as JSON. */
  snapshot: string;
  /** Each held override, as JSON. */
  overrides: Map<string, string>;
}

/** The overrides to send (with the JSON that will count as confirmed once they are accepted) and the ids to clear. */
function diffOverrides(overrides: ReadonlyMap<string, Override>, confirmed: ReadonlyMap<string, string>, rejected: string[]) {
  const mocks: Record<string, unknown> = {};
  const changed = new Map<string, string>();
  for (const [id, { value }] of overrides) {
    const json = toJson(value);
    if (confirmed.get(id) === json) continue;
    mocks[id] = value;
    changed.set(id, json);
  }
  // Confirmed overrides that are gone were reset; ones the hook's schema refused no longer apply.
  const cleared = [...new Set([...confirmed.keys()].filter((id) => !overrides.has(id)).concat(rejected))];
  return { mocks, changed, cleared };
}

export type SyncStatus = "connecting" | "connected" | "signed-out";

function Sync({ onStatus }: { onStatus: (status: SyncStatus) => void }) {
  const [sessionId] = useState(sessionIdFromUrl);
  // Identifies this tab, since a session can be open in several.
  const [origin] = useState(() => crypto.randomUUID().slice(0, 8));
  // Known once the server has confirmed who is signed in.
  const [userId, setUserId] = useState<string | null>(null);
  const ready = useRef(false);
  // Overrides from the server (after a reload), another tab or the MCP server, waiting for their hook to mount and the system to be on.
  const pending = useRef(new Map<string, unknown>());
  // Only what differs from this is sent.
  const confirmed = useRef<Confirmed>({ snapshot: "", overrides: new Map() });

  /** Hands waiting overrides to their hooks. Returns the ids whose hook rejected the value. */
  const applyPending = useCallback(() => {
    const rejected: string[] = [];
    if (!proxyStore.isEnabled()) return rejected;
    for (const [id, value] of pending.current) {
      const entry = entryById(id);
      if (!entry) continue;
      pending.current.delete(id);
      // Counts as confirmed, so a value that came from the server isn't echoed back.
      if (entry.setValue(value)) confirmed.current.overrides.set(id, toJson(value));
      else rejected.push(id);
    }
    return rejected;
  }, []);

  const flush = useCallback(() => {
    if (!ready.current) return;
    const rejected = applyPending();

    const { mocks, changed, cleared } = diffOverrides(proxyStore.getOverrides(), confirmed.current.overrides, rejected);
    const proxies = proxyStore.getSnapshot().map(describe);
    const enabled = proxyStore.isEnabled();
    const snapshot = toJson({ proxies, enabled });
    if (snapshot === confirmed.current.snapshot && changed.size === 0 && cleared.length === 0) return;
    // Only what the server accepted counts as confirmed, so a failed request is retried on the next flush.
    void post("sync", { sessionId, origin, state: { proxies, enabled, mocks, cleared } }).then((ok) => {
      if (!ok) return;
      confirmed.current.snapshot = snapshot;
      changed.forEach((json, id) => confirmed.current.overrides.set(id, json));
      cleared.forEach((id) => confirmed.current.overrides.delete(id));
    });
  }, [applyPending, origin, sessionId]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        flush();
      }, THROTTLE_MS);
    };
    const unsubscribe = [proxyStore.subscribe(schedule), proxyStore.subscribeEnabled(schedule), proxyStore.subscribeOverrides(schedule)];

    let cancelled = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    // Also the retry point for anything that failed to send.
    const beat = () => {
      void post("sync", { sessionId, origin, url: location.href, title: document.title });
      flush();
    };

    (async () => {
      const response = await fetch(`${ENDPOINT}/sync?sessionId=${encodeURIComponent(sessionId)}`).catch(() => null);
      if (cancelled || !response) return;
      if (response.status === 401) return onStatus("signed-out");
      if (!response.ok) return;
      const body = bootstrapSchema.safeParse(await response.json());
      if (cancelled || !body.success) return;

      for (const [id, value] of Object.entries(body.data.mocks)) pending.current.set(id, value);
      ready.current = true;
      onStatus("connected");
      setUserId(body.data.userId);
      beat();
      heartbeat = setInterval(beat, HEARTBEAT_MS);
    })();

    return () => {
      cancelled = true;
      ready.current = false;
      clearTimeout(timer);
      clearInterval(heartbeat);
      unsubscribe.forEach((off) => off());
    };
  }, [flush, onStatus, origin, sessionId]);

  // Overrides changed by another tab on this session, or through the MCP server. They go through the same path as ones restored from the server.
  const applyRemote = (change: MocksEvent) => {
    if (change.origin === origin) return;
    for (const id of change.cleared) {
      pending.current.delete(id);
      confirmed.current.overrides.delete(id);
      proxyStore.clearOverride(id);
    }
    for (const [id, value] of Object.entries(change.mocks)) pending.current.set(id, value);
    applyPending();
  };

  useRealtime({
    channels: [userId ? channelFor(userId, sessionId) : undefined],
    events: ["mocks", "enabled"],
    onData: (message) => {
      if (message.event === "mocks") applyRemote(message.data);
      else proxyStore.setEnabled(message.data.enabled);
    },
  });

  return null;
}

/** Mirrors this tab's proxied values to the cloud and applies override changes that arrive from the MCP server or other tabs. Renders nothing. */
export function ProxySync({ onStatus }: { onStatus: (status: SyncStatus) => void }) {
  return (
    <RealtimeProvider api={{ url: "/api/realtime" }}>
      <Sync onStatus={onStatus} />
    </RealtimeProvider>
  );
}
