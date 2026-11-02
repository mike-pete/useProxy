import { useCallback, useDebugValue, useRef, useState } from "react";

export interface UseProxyOptions {
  /** Name shown next to the hook in React DevTools. */
  label?: string;
  /** Store the override in state (re-renders on set/reset) or a ref (no re-render). Defaults to true. */
  reactive?: boolean;
}

const NO_OVERRIDE = Symbol("no-override");

export interface UseProxyResult<T> {
  /** The override if one is set, otherwise the proxied value. */
  value: T;
  /** Override the returned value. */
  set: (next: T) => void;
  /** Drop the override and go back to returning the proxied value. */
  reset: () => void;
}

export function useProxy<T>(
  valToProxy: T,
  options: UseProxyOptions = {},
): UseProxyResult<T> {
  const { label, reactive = true } = options;

  const [stateOverride, setStateOverride] = useState<T | typeof NO_OVERRIDE>(NO_OVERRIDE);
  const refOverride = useRef<T | typeof NO_OVERRIDE>(NO_OVERRIDE);

  const set = useCallback(
    (next: T) => {
      if (reactive) setStateOverride(() => next);
      else refOverride.current = next;
    },
    [reactive],
  );

  const reset = useCallback(() => {
    if (reactive) setStateOverride(NO_OVERRIDE);
    else refOverride.current = NO_OVERRIDE;
  }, [reactive]);

  const override = reactive ? stateOverride : refOverride.current;
  const value = override === NO_OVERRIDE ? valToProxy : override;

  useDebugValue(value, (v) => (label ? `${label}: ${String(v)}` : String(v)));

  return { value, set, reset };
}
