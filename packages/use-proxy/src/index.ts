import { useCallback, useDebugValue, useRef, useState } from "react";

/** Structural match for a zod schema (v3 and v4), so the library needs no zod dependency. */
export interface ProxySchema<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: readonly unknown[] } };
}

export interface UseProxyOptions<T> {
  /** Name shown next to the hook in React DevTools and in validation warnings. */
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

  const [stateOverride, setStateOverride] = useState<T | typeof NO_OVERRIDE>(NO_OVERRIDE);
  const refOverride = useRef<T | typeof NO_OVERRIDE>(NO_OVERRIDE);

  const setValue = useCallback(
    (next: T) => {
      let accepted = next;

      if (schema) {
        const result = schema.safeParse(next);
        if (!result.success) {
          console.warn(`[useProxy${label ? `: ${label}` : ""}] rejected value`, result.error);
          return false;
        }
        accepted = result.data;
      }

      if (reactive) setStateOverride(() => accepted);
      else refOverride.current = accepted;
      return true;
    },
    [reactive, schema, label],
  );

  const reset = useCallback(() => {
    if (reactive) setStateOverride(NO_OVERRIDE);
    else refOverride.current = NO_OVERRIDE;
  }, [reactive]);

  const override = reactive ? stateOverride : refOverride.current;
  const value = override === NO_OVERRIDE ? valToProxy : override;

  useDebugValue(value, (v) => (label ? `${label}: ${String(v)}` : String(v)));

  return { value, setValue, reset };
}
