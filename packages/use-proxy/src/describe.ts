import type { ProxyEntry } from "./store";
import type { ProxyDescription } from "./protocol";

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

interface ZodNode {
  _zod: { def: Record<string, unknown> };
}

const isZod = (value: unknown): value is ZodNode =>
  typeof value === "object" && value !== null && "_zod" in value;

const PRIMITIVES = new Set(["string", "number", "boolean", "bigint", "date", "null", "undefined", "any", "unknown", "never", "nan", "symbol", "void"]);

function checkToCode(def: Record<string, unknown>): string {
  const value = def.value as number | bigint;
  switch (def.check) {
    case "less_than":
      return def.inclusive ? `.max(${value})` : `.lt(${value})`;
    case "greater_than":
      return def.inclusive ? `.min(${value})` : `.gt(${value})`;
    case "multiple_of":
      return `.multipleOf(${value})`;
    case "min_length":
      return `.min(${def.minimum})`;
    case "max_length":
      return `.max(${def.maximum})`;
    case "length_equals":
      return `.length(${def.length})`;
    case "number_format":
      return def.format === "safeint" ? ".int()" : `.check(/* ${def.format} */)`;
    case "string_format": {
      if (def.format === "regex") return `.regex(${String(def.pattern)})`;
      if (def.format === "includes") return `.includes(${JSON.stringify(def.includes)})`;
      if (def.format === "starts_with") return `.startsWith(${JSON.stringify(def.prefix)})`;
      if (def.format === "ends_with") return `.endsWith(${JSON.stringify(def.suffix)})`;
      return `.${def.format}()`;
    }
    case "custom":
      return ".refine(/* custom */)";
    default:
      return `.check(/* ${String(def.check)} */)`;
  }
}

/**
 * Zod doesn't keep its source, so this rebuilds equivalent code from the schema's definition.
 * Best effort: custom refinements and transforms show as placeholders.
 */
export function zodToCode(schema: unknown, depth = 0): string {
  if (!isZod(schema)) return "z.unknown()";
  const def = schema._zod.def;
  const type = String(def.type);
  const inner = (key: string) => zodToCode(def[key], depth);
  const checks = ((def.checks as ZodNode[] | undefined) ?? []).map((check) => checkToCode(check._zod.def)).join("");

  if (PRIMITIVES.has(type)) return `z.${type === "undefined" ? "undefined" : type}()${checks}`;

  switch (type) {
    case "optional":
    case "nullable":
    case "readonly":
    case "nonoptional":
      return `${inner("innerType")}.${type}()`;
    case "default":
    case "prefault":
      return `${inner("innerType")}.${type}(${JSON.stringify(def.defaultValue)})`;
    case "array":
      return `z.array(${zodToCode(def.element, depth)})${checks}`;
    case "object": {
      const shape = def.shape as Record<string, unknown>;
      const keys = Object.keys(shape);
      if (keys.length === 0) return "z.object({})";
      const indent = "  ".repeat(depth + 1);
      const fields = keys.map((key) => {
        const name = IDENTIFIER.test(key) ? key : JSON.stringify(key);
        return `${indent}${name}: ${zodToCode(shape[key], depth + 1)},`;
      });
      return `z.object({\n${fields.join("\n")}\n${"  ".repeat(depth)}})`;
    }
    case "enum":
      return `z.enum(${JSON.stringify(Object.values(def.entries as object))})`;
    case "literal": {
      const values = def.values as unknown[];
      return values.length === 1 ? `z.literal(${JSON.stringify(values[0])})` : `z.literal(${JSON.stringify(values)})`;
    }
    case "union":
      return `z.union([${(def.options as unknown[]).map((option) => zodToCode(option, depth)).join(", ")}])`;
    case "tuple":
      return `z.tuple([${(def.items as unknown[]).map((item) => zodToCode(item, depth)).join(", ")}])`;
    case "record":
      return `z.record(${zodToCode(def.keyType, depth)}, ${zodToCode(def.valueType, depth)})`;
    case "pipe":
      return `${zodToCode(def.in, depth)}.pipe(${zodToCode(def.out, depth)})`;
    case "transform":
      return "z.transform(/* fn */)";
    default:
      return `z.unknown() /* ${type} */`;
  }
}

/** The zod code for a schema, or undefined if it isn't a zod v4 schema. */
export const schemaToZodCode = (schema: ProxyEntry["schema"]): string | undefined =>
  isZod(schema) ? zodToCode(schema) : undefined;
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
const zodCode = new WeakMap<object, string | undefined>();

/** An entry as it goes over the wire: the schema becomes zod code, which an LLM can read. */
export function describe(entry: ProxyEntry): ProxyDescription {
  let schema: string | undefined;
  if (entry.schema) {
    if (!zodCode.has(entry.schema)) zodCode.set(entry.schema, schemaToZodCode(entry.schema));
    schema = zodCode.get(entry.schema);
  }
  return {
    id: entry.id,
    reactive: entry.reactive,
    overridden: entry.overridden,
    proxied: entry.proxied,
    override: entry.overridden ? entry.override : undefined,
    value: entry.value,
    schema,
  };
}
