import { useSyncExternalStore } from "react";
import type { ProxySchema } from "./index";

/** What a mounted hook publishes: everything about it that doesn't depend on its override or on whether the system is enabled. */
export interface ProxyRegistration {
  /** The id passed to useProxy. Names the entry in the devtools and MCP tools, and keys it in the store. */
  id: string;
  /** Which hook instance owns the entry (React's useId), for finding its DOM and telling apart two hooks that share an id. */
  instanceId: string;
  reactive: boolean;
  schema?: ProxySchema<unknown>;
  /** The value passed to useProxy. */
  proxied: unknown;
  /** The hook's own setValue, so tools can write through the same validation. */
  setValue: (next: unknown) => boolean;
  reset: () => void;
}

/** A registration plus the state the store derives from it: its override and whether that applies. */
export interface ProxyEntry extends ProxyRegistration {
  /** An override is held. It only applies while the system is enabled, so `value` can differ. */
  overridden: boolean;
  override: unknown;
  /** What the hook currently returns. */
  value: unknown;
}

/** A held override, boxed so a stored `undefined` still counts as one. */
export interface Override {
  readonly value: unknown;
}

export interface ProxyStore {
  subscribe(listener: () => void): () => void;
  /** Referentially stable until an entry is added, changed or removed. */
  getSnapshot(): readonly ProxyEntry[];
  upsert(registration: ProxyRegistration): void;
  /** Removes the entry, unless another hook instance has since taken the id. */
  remove(id: string, instanceId: string): void;
  clear(): void;
  /** Overrides are keyed by id and kept here, not in the hook, so they outlive it: a remounted hook gets its override back until it is reset. */
  getOverride(id: string): Override | undefined;
  /** Every held override. Referentially stable until one changes. */
  getOverrides(): ReadonlyMap<string, Override>;
  setOverride(id: string, value: unknown): void;
  clearOverride(id: string): void;
  subscribeOverrides(listener: () => void): () => void;
  /** Whether useProxy applies overrides. When off, every hook passes its value straight through. */
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
  subscribeEnabled(listener: () => void): () => void;
  /** Whether the page has an open connection to a `useproxy serve` process. Set by the connector. */
  isConnected(): boolean;
  setConnected(connected: boolean): void;
  subscribeConnected(listener: () => void): () => void;
}

const ENABLED_KEY = "useproxy.enabled";

// Touching localStorage outside a browser (SSR, or Node importing the package) can warn, so only a window gets to.
const storage = (): Storage | undefined => (typeof window === "undefined" ? undefined : window.localStorage);

function readEnabled(): boolean {
  try {
    return storage()?.getItem(ENABLED_KEY) !== "0";
  } catch {
    return true;
  }
}

const EMPTY: readonly ProxyEntry[] = [];
const NO_OVERRIDES: ReadonlyMap<string, Override> = new Map();

const same = (a: object, b: object) => (Object.keys(a) as (keyof typeof a)[]).every((key) => Object.is(a[key], b[key]));

function createStore(): ProxyStore {
  const registrations = new Map<string, ProxyRegistration>();
  const listeners = new Set<() => void>();
  const enabledListeners = new Set<() => void>();
  const overrideListeners = new Set<() => void>();
  const connectedListeners = new Set<() => void>();
  const warned = new Set<string>();
  let entries = new Map<string, ProxyEntry>();
  let snapshot: readonly ProxyEntry[] = EMPTY;
  let overrides = NO_OVERRIDES;
  let enabled = readEnabled();
  let connected = false;

  // Entries are derived from the registrations, the overrides and the enabled flag, so those are the only things that change.
  // An entry that came out the same is reused, and nothing is announced if none changed.
  const rebuild = () => {
    const next = new Map<string, ProxyEntry>();
    for (const [id, registration] of registrations) {
      const held = overrides.get(id);
      const entry: ProxyEntry = { ...registration, overridden: !!held, override: held?.value, value: held && enabled ? held.value : registration.proxied };
      const previous = entries.get(id);
      next.set(id, previous && same(previous, entry) ? previous : entry);
    }
    const unchanged = next.size === entries.size && [...next].every(([id, entry]) => entries.get(id) === entry);
    entries = next;
    if (unchanged) return;
    snapshot = next.size ? [...next.values()] : EMPTY;
    listeners.forEach((listener) => listener());
  };

  const setOverrides = (next: ReadonlyMap<string, Override>) => {
    overrides = next;
    overrideListeners.forEach((listener) => listener());
    rebuild();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    upsert(registration) {
      const current = registrations.get(registration.id);
      if (current && current.instanceId !== registration.instanceId && !warned.has(registration.id)) {
        warned.add(registration.id);
        console.warn(`[useProxy] more than one mounted hook uses the id "${registration.id}". Ids must be unique; the latest one wins.`);
      }
      if (current && same(current, registration)) return;
      registrations.set(registration.id, registration);
      rebuild();
    },
    remove(id, instanceId) {
      if (registrations.get(id)?.instanceId !== instanceId) return;
      registrations.delete(id);
      rebuild();
    },
    clear() {
      registrations.clear();
      rebuild();
    },
    getOverride: (id) => overrides.get(id),
    getOverrides: () => overrides,
    setOverride: (id, value) => setOverrides(new Map(overrides).set(id, { value })),
    clearOverride(id) {
      if (!overrides.has(id)) return;
      const next = new Map(overrides);
      next.delete(id);
      setOverrides(next);
    },
    subscribeOverrides(listener) {
      overrideListeners.add(listener);
      return () => overrideListeners.delete(listener);
    },
    isEnabled: () => enabled,
    setEnabled(next) {
      if (next === enabled) return;
      enabled = next;
      try {
        storage()?.setItem(ENABLED_KEY, next ? "1" : "0");
      } catch {
        // Storage can be blocked; the toggle still works for this page load.
      }
      enabledListeners.forEach((listener) => listener());
      rebuild();
    },
    subscribeEnabled(listener) {
      enabledListeners.add(listener);
      return () => enabledListeners.delete(listener);
    },
    isConnected: () => connected,
    setConnected(next) {
      if (next === connected) return;
      connected = next;
      connectedListeners.forEach((listener) => listener());
    },
    subscribeConnected(listener) {
      connectedListeners.add(listener);
      return () => connectedListeners.delete(listener);
    },
  };
}

// One store per page, shared by duplicate copies of the package and across HMR.
const STORE_KEY = Symbol.for("useproxy.store");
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

/** Whether the page is connected to a `useproxy serve` process. Re-renders only when that changes. */
export function useProxyConnected(): boolean {
  return useSyncExternalStore(proxyStore.subscribeConnected, proxyStore.isConnected, () => false);
}
