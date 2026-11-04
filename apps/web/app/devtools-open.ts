import { useSyncExternalStore } from "react";

// Whether the drawer is expanded. Outside the drawer so a page can open it without loading the editor.
let open = false;
const listeners = new Set<() => void>();

export const isDevtoolsOpen = () => open;

export function setDevtoolsOpen(next: boolean) {
  if (next === open) return;
  open = next;
  listeners.forEach((listener) => listener());
}

export function useDevtoolsOpen() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => open,
    () => false,
  );
}
