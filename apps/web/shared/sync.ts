import { z } from "zod";

/** Ids come from the browser and end up inside Redis key names. */
export const safeId = z.string().regex(/^[\w-]{1,64}$/);

/** What a tab's schema looks like to the server: zod's own JSON Schema type, so it can be rebuilt as zod. */
export type JsonSchema = Exclude<Parameters<typeof z.fromJSONSchema>[0], boolean>;

/** What a tab reports for one mounted useProxy. */
export const proxyDescriptionSchema = z.object({
  id: z.string(),
  reactive: z.boolean(),
  overridden: z.boolean(),
  proxied: z.unknown().optional(),
  override: z.unknown().optional(),
  value: z.unknown().optional(),
  schema: z.object({ zod: z.string().optional(), jsonSchema: z.custom<JsonSchema>((value) => typeof value === "object" && value !== null).optional() }).optional(),
});
export type ProxyDescription = z.infer<typeof proxyDescriptionSchema>;

const changes = z.object({ mocks: z.record(z.string(), z.unknown()), cleared: z.array(z.string()) });

export type MocksChange = z.infer<typeof changes>;

/** An override change made in one tab, for the other tabs on the same session. `origin` is the tab that made it. */
export const mocksEventSchema = changes.extend({ origin: safeId });
export type MocksEvent = z.infer<typeof mocksEventSchema>;

/** The proxy system was turned on or off from outside the tab (by the MCP server). */
export const enabledEventSchema = z.object({ enabled: z.boolean() });

/** A tab reports in: it is alive, and (when something changed) what it currently holds. */
export const syncSchema = z.object({
  sessionId: safeId,
  // Which tab is reporting; sessions can be open in several tabs.
  origin: safeId,
  url: z.string().optional(),
  title: z.string().optional(),
  // Absent on a bare heartbeat, which is what keeps the session alive.
  state: changes.extend({ proxies: z.array(proxyDescriptionSchema), enabled: z.boolean() }).optional(),
});
export type SyncState = NonNullable<z.infer<typeof syncSchema>["state"]>;

/** What a tab learns when it connects: who is signed in, and the overrides its session held before a reload. */
export const bootstrapSchema = z.object({ userId: z.string(), mocks: z.record(z.string(), z.unknown()) });
export type Bootstrap = z.infer<typeof bootstrapSchema>;
