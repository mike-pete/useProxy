// Resolves a useProxy entry to the DOM it rendered by walking React's fiber tree (internal, dev only).
// Everything is feature-detected: if React's internals change this finds nothing and the UI degrades.

type Fiber = {
  child: Fiber | null;
  sibling: Fiber | null;
  return: Fiber | null;
  memoizedState: unknown;
  stateNode: unknown;
};

type Hook = { memoizedState: unknown; next: Hook | null };

function committedRoot(from: Element): Fiber | null {
  const key = Object.keys(from).find((k) => k.startsWith("__reactFiber$"));
  if (!key) return null;

  let fiber = (from as unknown as Record<string, Fiber>)[key];
  while (fiber.return) fiber = fiber.return;

  // React swaps two copies of each fiber; FiberRoot.current is the committed one.
  const current = (fiber.stateNode as { current?: Fiber } | null)?.current;
  return current ?? fiber;
}

function ownsHook(fiber: Fiber, id: string): boolean {
  let hook = fiber.memoizedState as Hook | null;
  while (hook && typeof hook === "object") {
    if (hook.memoizedState === id) return true;
    hook = hook.next;
  }
  return false;
}

function findFiber(root: Fiber, id: string): Fiber | null {
  const stack = [root];
  while (stack.length) {
    const fiber = stack.pop()!;
    if (ownsHook(fiber, id)) return fiber;
    if (fiber.sibling) stack.push(fiber.sibling);
    if (fiber.child) stack.push(fiber.child);
  }
  return null;
}

/** The outermost DOM elements rendered beneath a component fiber. */
function hostElements(component: Fiber): Element[] {
  const found: Element[] = [];
  const stack = component.child ? [component.child] : [];
  while (stack.length) {
    const fiber = stack.pop()!;
    if (fiber.stateNode instanceof Element) found.push(fiber.stateNode);
    else if (fiber.child) stack.push(fiber.child);
    if (fiber.sibling) stack.push(fiber.sibling);
  }
  return found;
}

/** `from` is any element React rendered; it is used to reach the root of the tree. */
export function findElements(id: string, from: Element): Element[] {
  const root = committedRoot(from);
  const fiber = root && findFiber(root, id);
  return fiber ? hostElements(fiber) : [];
}

let overlays: HTMLElement[] = [];

export function clearHighlight() {
  overlays.forEach((overlay) => overlay.remove());
  overlays = [];
}

export function showHighlight(elements: Element[]) {
  clearHighlight();
  for (const element of elements) {
    const rect = element.getBoundingClientRect();
    const overlay = document.createElement("div");
    Object.assign(overlay.style, {
      position: "fixed",
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      background: "rgba(80, 140, 255, 0.25)",
      outline: "2px solid rgb(80, 140, 255)",
      pointerEvents: "none",
      zIndex: "2147483646",
    });
    document.documentElement.appendChild(overlay);
    overlays.push(overlay);
  }
}
