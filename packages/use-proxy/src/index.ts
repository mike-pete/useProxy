import { useCallback, useDebugValue, useEffect, useId, useRef, useState } from "react";
import { proxyStore, useProxyEnabled } from "./store";

export { proxyStore, useProxyEnabled, useProxyEntries } from "./store";
export type { ProxyEntry, ProxyStore } from "./store";

declare const process: { env: { NODE_ENV?: string } };

const DEV = process.env.NODE_ENV !== "production";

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

export interface UseProxyOptions<T> {
  /** Name shown next to the hook in React DevTools, validation warnings and the proxy store. */
  label?: string;
  /** Store the override in state (re-renders on setValue/reset) or a ref (no re-render). Defaults to true. */
  reactive?: boolean;
  /** Validates values passed to setValue; invalid values are rejected. Define it outside the component so setValue stays stable. */
  schema?: ProxySchema<T>;
}

const NO_OVERRIDE = Symbol("no-override");

export interface UseProxyResult<T> {
  /** The override if one is set, otherwise the proxied value. */
  value: T;
  /** Override the returned value. Returns false, and leaves the value unchanged, if it fails the schema. */
  setValue: (next: T) => boolean;
  /** Drop the override and go back to returning the proxied value. */
  reset: () => void;
}

export function useProxy<T>(
  valToProxy: T,
  options: UseProxyOptions<T> = {},
): UseProxyResult<T> {
  const { label, reactive = true, schema } = options;
  const id = useId();
  const enabled = useProxyEnabled();

  const [stateOverride, setStateOverride] = useState<T | typeof NO_OVERRIDE>(NO_OVERRIDE);
  const refOverride = useRef<T | typeof NO_OVERRIDE>(NO_OVERRIDE);

  const setValue = useCallback(
    (next: T) => {
      if (!enabled) return false;
      let accepted = next;

      if (schema) {
        const result = schema.safeParse(next);
        if (!result.success) {
          console.warn(`[useProxy${label ? `: ${label}` : ""}] rejected value`, result.error);
          return false;
        }
        accepted = result.data;
      }

      if (reactive) {
        setStateOverride(() => accepted);
      } else {
        refOverride.current = accepted;
        // A ref write never renders, so tell the store directly.
        if (DEV) {
          proxyStore.patch(id, (e) => ({ ...e, overridden: true, override: accepted, value: accepted }));
        }
      }
      return true;
    },
    [enabled, reactive, schema, label, id],
  );

  const reset = useCallback(() => {
    if (reactive) {
      setStateOverride(NO_OVERRIDE);
    } else {
      refOverride.current = NO_OVERRIDE;
      if (DEV) {
        proxyStore.patch(id, (e) => ({ ...e, overridden: false, override: undefined, value: e.proxied }));
      }
    }
  }, [reactive, id]);

  const override = reactive ? stateOverride : refOverride.current;
  // Overrides are kept while the system is off, so turning it back on restores them.
  const hasOverride = override !== NO_OVERRIDE;
  const overridden = enabled && hasOverride;
  const value = overridden ? (override as T) : valToProxy;

  useDebugValue(value, (v) => (label ? `${label}: ${String(v)}` : String(v)));

  // Publish after commit: render can be repeated or discarded, and must not notify other components.
  useEffect(() => {
    if (!DEV) return;
    proxyStore.upsert({
      id,
      label,
      reactive,
      schema,
      proxied: valToProxy,
      overridden: hasOverride,
      override: hasOverride ? override : undefined,
      value,
      setValue: setValue as (next: unknown) => boolean,
      reset,
    });
  }, [id, label, reactive, schema, valToProxy, hasOverride, override, value, setValue, reset]);

  useEffect(() => {
    if (!DEV) return;
    return () => proxyStore.remove(id);
  }, [id]);

  return { value, setValue, reset };
}
