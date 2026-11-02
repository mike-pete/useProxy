import { useSyncExternalStore } from "react";
import type { ProxySchema } from "./index";

export interface ProxyEntry {
  id: string;
  label?: string;
  reactive: boolean;
  schema?: ProxySchema<unknown>;
  /** The value passed to useProxy. */
  proxied: unknown;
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
  remove(id: string): void;
  clear(): void;
}

const EMPTY: readonly ProxyEntry[] = [];

function createStore(): ProxyStore {
  const entries = new Map<string, ProxyEntry>();
  const listeners = new Set<() => void>();
  let snapshot: readonly ProxyEntry[] = EMPTY;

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
    remove(id) {
      if (entries.delete(id)) emit();
    },
    clear() {
      if (!entries.size) return;
      entries.clear();
      emit();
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
