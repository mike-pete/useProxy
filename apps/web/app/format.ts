const MAX_DEPTH = 3;
const MAX_ITEMS = 20;
const MAX_STRING = 200;

/** Renders any value as a string without throwing, looping or flooding the UI. */
export function format(value: unknown, depth = 0, seen = new WeakSet<object>()): string {
  try {
    switch (typeof value) {
      case "undefined":
        return "undefined";
      case "string":
        return JSON.stringify(value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value);
      case "bigint":
        return `${value}n`;
      case "symbol":
        return value.toString();
      case "function":
        return `ƒ ${value.name || "anonymous"}()`;
      case "object":
        break;
      default:
        return String(value);
    }

    if (value === null) return "null";
    if (seen.has(value)) return "[Circular]";
    if (value instanceof Date) return `Date(${Number.isNaN(value.getTime()) ? "Invalid" : value.toISOString()})`;
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (typeof Node !== "undefined" && value instanceof Node) return `<${value.nodeName.toLowerCase()}>`;
    if (depth >= MAX_DEPTH) return Array.isArray(value) ? `Array(${value.length})` : "{…}";

    seen.add(value);

    const more = (total: number) => (total > MAX_ITEMS ? `, … ${total - MAX_ITEMS} more` : "");

    if (Array.isArray(value)) {
      const items = value.slice(0, MAX_ITEMS).map((v) => format(v, depth + 1, seen));
      return `[${items.join(", ")}${more(value.length)}]`;
    }
    if (value instanceof Map) {
      const items = [...value].slice(0, MAX_ITEMS).map(([k, v]) => `${format(k, depth + 1, seen)} => ${format(v, depth + 1, seen)}`);
      return `Map(${value.size}) {${items.join(", ")}${more(value.size)}}`;
    }
    if (value instanceof Set) {
      const items = [...value].slice(0, MAX_ITEMS).map((v) => format(v, depth + 1, seen));
      return `Set(${value.size}) {${items.join(", ")}${more(value.size)}}`;
    }

    const keys = Object.keys(value);
    const items = keys.slice(0, MAX_ITEMS).map((key) => {
      let shown: string;
      try {
        shown = format((value as Record<string, unknown>)[key], depth + 1, seen);
      } catch (error) {
        shown = `[Error: ${error instanceof Error ? error.message : "unreadable"}]`;
      }
      return `${key}: ${shown}`;
    });
    const name = Object.getPrototypeOf(value)?.constructor?.name;
    const prefix = name && name !== "Object" ? `${name} ` : "";
    return `${prefix}{${items.join(", ")}${more(keys.length)}}`;
  } catch (error) {
    return `[Error: ${error instanceof Error ? error.message : "unreadable"}]`;
  }
}
