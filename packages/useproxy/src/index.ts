import { useCallback, useDebugValue, useEffect, useId, useSyncExternalStore } from "react";
import { startConnector } from "./connect";
import { proxyStore, useProxyEnabled } from "./store";

export { configureProxy } from "./config";
export { proxyStore, useProxyConnected, useProxyEnabled, useProxyEntries } from "./store";
export type { Override, ProxyEntry, ProxyRegistration, ProxyStore } from "./store";

export interface ProxyIssue {
  path: readonly PropertyKey[];
  message: string;
}

/** Structural match for a zod schema (v3 and v4), so the library needs no zod dependency. */
export interface ProxySchema<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: readonly ProxyIssue[] } };
}

export interface UseProxyInput<T> {
  /** Names this proxy to the CLI, and keys it in the store. Must be unique among mounted hooks: hooks that share an id share one override. */
  id: string;
  /** The value to proxy. */
  value: T;
  /** Store the override in state (re-renders on setValue/reset) or a ref (no re-render). Defaults to true. */
  reactive?: boolean;
  /** Validates values passed to setValue; invalid values are rejected. Define it outside the component so setValue stays stable. */
  schema?: ProxySchema<T>;
}

export interface UseProxyResult<T> {
  /** The override if one is set, otherwise the proxied value. */
  value: T;
  /** Override the returned value. Returns false, and leaves the value unchanged, if it fails the schema. */
  setValue: (next: T) => boolean;
  /** Drop the override and go back to returning the proxied value. */
  reset: () => void;
}

const noSubscribe = () => () => {};
const noOverride = () => undefined;

export function useProxy<T>({ id, value: valToProxy, reactive = true, schema }: UseProxyInput<T>): UseProxyResult<T> {
  const instanceId = useId();
  const enabled = useProxyEnabled();

  // A non-reactive hook reads the override on each render but isn't re-rendered when it changes.
  const held = useSyncExternalStore(reactive ? proxyStore.subscribeOverrides : noSubscribe, () => proxyStore.getOverride(id), noOverride);

  const setValue = useCallback(
    (next: T) => {
      if (!proxyStore.isEnabled()) return false;
      let accepted = next;

      if (schema) {
        const result = schema.safeParse(next);
        if (!result.success) {
          console.warn(`[useProxy: ${id}] rejected value`, result.error);
          return false;
        }
        accepted = result.data;
      }

      proxyStore.setOverride(id, accepted);
      return true;
    },
    [schema, id],
  );

  const reset = useCallback(() => proxyStore.clearOverride(id), [id]);

  // Overrides are kept while the system is off, so turning it back on restores them.
  const hasOverride = held !== undefined;
  const override = held?.value;
  const value = enabled && hasOverride ? (override as T) : valToProxy;

  useDebugValue(value, (v) => `${id}: ${String(v)}`);

  // Publish after commit: render can be repeated or discarded, and must not notify other components.
  useEffect(() => {
    startConnector();
    proxyStore.upsert({
      id,
      instanceId,
      reactive,
      schema,
      proxied: valToProxy,
      setValue: setValue as (next: unknown) => boolean,
      reset,
    });
  }, [id, instanceId, reactive, schema, valToProxy, setValue, reset]);

  useEffect(() => {
    return () => proxyStore.remove(id, instanceId);
  }, [id, instanceId]);

  return { value, setValue, reset };
}
