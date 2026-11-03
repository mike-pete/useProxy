import type { ProxyEntry } from "use-proxy";
import type { ProxyDescription } from "@/shared/sync";
import { schemaToZodCode, toJsonSchema } from "./schema";

/** JSON.stringify replacer for app state: keeps Maps, Sets, errors, functions and cycles readable instead of throwing. */
export function replacer() {
  // The chain of objects being serialized, so a shared (not circular) reference is still written out in full.
  const ancestors: unknown[] = [];
  return function (this: unknown, _key: string, value: unknown) {
    if (typeof value === "bigint") return `${value}n`;
    if (typeof value === "function") return `[Function ${value.name || "anonymous"}]`;
    if (typeof value === "symbol") return value.toString();
    if (typeof value !== "object" || value === null) return value;
    while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) ancestors.pop();
    if (ancestors.includes(value)) return "[Circular]";
    ancestors.push(value);
    if (value instanceof Map) return { __type: "Map", entries: [...value.entries()] };
    if (value instanceof Set) return { __type: "Set", values: [...value.values()] };
    if (value instanceof Error) return { __type: "Error", name: value.name, message: value.message };
    return value;
  };
}

// Rendering a schema is slow and it never changes, so it is done once per schema.
const schemaDocs = new WeakMap<object, ProxyDescription["schema"]>();

export function describe(entry: ProxyEntry): ProxyDescription {
  return {
    id: entry.id,
    reactive: entry.reactive,
    // An override is held, but only applies while the system is enabled.
    overridden: entry.overridden,
    proxied: entry.proxied,
    override: entry.overridden ? entry.override : undefined,
    value: entry.value,
    schema: describeSchema(entry.schema),
  };
}

function describeSchema(schema: ProxyEntry["schema"]): ProxyDescription["schema"] {
  if (!schema) return undefined;
  let docs = schemaDocs.get(schema);
  if (!docs) schemaDocs.set(schema, (docs = { zod: schemaToZodCode(schema), jsonSchema: toJsonSchema(schema) }));
  return docs;
}
