import { useSyncExternalStore } from "react";
import type { ProxySchema } from "./index";

export interface ProxyEntry {
  /** The id passed to useProxy. Names the entry in the devtools and MCP tools, and keys it in the store. */
  id: string;
  /** Which hook instance owns the entry (React's useId), for finding its DOM and telling apart two hooks that share an id. */
  instanceId: string;
  reactive: boolean;
  schema?: ProxySchema<unknown>;
  /** The value passed to useProxy. */
  proxied: unknown;
  /** An override is held. It only applies while the system is enabled, so `value` can differ. */
  overridden: boolean;
  override: unknown;
  /** What the hook currently returns. */
  value: unknown;
  /** The hook's own setValue, so tools can write through the same validation. */
  setValue: (next: unknown) => boolean;
  reset: () => void;
}

export interface ProxyStore {
  subscribe(listener: () => void): () => void;
  /** Referentially stable until an entry is added, changed or removed. */
  getSnapshot(): readonly ProxyEntry[];
  upsert(entry: ProxyEntry): void;
  patch(id: string, update: (entry: ProxyEntry) => ProxyEntry): void;
  /** Removes the entry, unless another hook instance has since taken the id. */
  remove(id: string, instanceId: string): void;
  clear(): void;
  /** Whether useProxy applies overrides. When off, every hook passes its value straight through. */
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
  subscribeEnabled(listener: () => void): () => void;
}

const ENABLED_KEY = "use-proxy.enabled";

function readEnabled(): boolean {
  try {
    return globalThis.localStorage?.getItem(ENABLED_KEY) !== "0";
  } catch {
    return true;
  }
}

const EMPTY: readonly ProxyEntry[] = [];

function createStore(): ProxyStore {
  const entries = new Map<string, ProxyEntry>();
  const listeners = new Set<() => void>();
  const enabledListeners = new Set<() => void>();
  const warned = new Set<string>();
  let snapshot: readonly ProxyEntry[] = EMPTY;
  let enabled = readEnabled();

  const emit = () => {
    snapshot = entries.size ? [...entries.values()] : EMPTY;
    listeners.forEach((listener) => listener());
  };

  const same = (a: ProxyEntry, b: ProxyEntry) =>
    (Object.keys(a) as (keyof ProxyEntry)[]).every((key) => Object.is(a[key], b[key]));

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    upsert(entry) {
      const current = entries.get(entry.id);
      if (current && current.instanceId !== entry.instanceId && !warned.has(entry.id)) {
        warned.add(entry.id);
        console.warn(`[useProxy] more than one mounted hook uses the id "${entry.id}". Ids must be unique; the latest one wins.`);
      }
      if (current && same(current, entry)) return;
      entries.set(entry.id, entry);
      emit();
    },
    patch(id, update) {
      const current = entries.get(id);
      if (!current) return;
      const next = update(current);
      if (same(current, next)) return;
      entries.set(id, next);
      emit();
    },
    remove(id, instanceId) {
      if (entries.get(id)?.instanceId !== instanceId) return;
      entries.delete(id);
      emit();
    },
    clear() {
      if (!entries.size) return;
      entries.clear();
      emit();
    },
    isEnabled: () => enabled,
    setEnabled(next) {
      if (next === enabled) return;
      enabled = next;
      try {
        globalThis.localStorage?.setItem(ENABLED_KEY, next ? "1" : "0");
      } catch {
        // Storage can be blocked; the toggle still works for this page load.
      }
      enabledListeners.forEach((listener) => listener());
    },
    subscribeEnabled(listener) {
      enabledListeners.add(listener);
      return () => enabledListeners.delete(listener);
    },
  };
}

// One store per page, shared by duplicate copies of the package and across HMR.
const STORE_KEY = Symbol.for("use-proxy.store");
const globals = globalThis as unknown as Record<symbol, ProxyStore | undefined>;

export const proxyStore: ProxyStore = (globals[STORE_KEY] ??= createStore());

/** Every mounted useProxy, live. Re-renders only the caller, never the proxied components. */
export function useProxyEntries(): readonly ProxyEntry[] {
  return useSyncExternalStore(proxyStore.subscribe, proxyStore.getSnapshot, () => EMPTY);
}

/** Whether the proxy system is on. Re-renders only when it is toggled. */
export function useProxyEnabled(): boolean {
  return useSyncExternalStore(proxyStore.subscribeEnabled, proxyStore.isEnabled, () => true);
}
