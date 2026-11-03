import { z } from "zod";
import type { JsonSchema } from "@/shared/sync";
import { readProxies, saveMocks, sessionChannel } from "./sessions";

// The origin of changes made through the MCP server rather than by a tab.
const MCP_ORIGIN = "mcp";

/** The schema as the tab described it (JSON Schema), rebuilt as zod. Refinements and transforms don't survive, so the tab still applies its real schema and drops a value it refuses. */
function schemaIssues(jsonSchema: JsonSchema, value: unknown) {
  const result = z.fromJSONSchema(jsonSchema).safeParse(value);
  if (result.success) return [];
  return result.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message }));
}

/** Holds an override for the session and tells its tabs, which apply it (and drop it if their schema refuses it). */
export async function setMock(userId: string, sessionId: string, id: string, value: unknown) {
  const { enabled, proxies } = await readProxies(userId, sessionId);
  const proxy = proxies.find((candidate) => candidate.id === id);
  if (!proxy) throw new Error(`No proxy with id "${id}". Mounted: ${proxies.map((candidate) => candidate.id).join(", ") || "none"}`);
  if (!enabled) throw new Error("useProxy is turned off, so overrides can't be applied. Enable it first.");
  const issues = proxy.schema?.jsonSchema ? schemaIssues(proxy.schema.jsonSchema, value) : [];
  if (issues.length > 0) return { applied: false, issues };

  await saveMocks(userId, sessionId, MCP_ORIGIN, { mocks: { [id]: value }, cleared: [] });
  return { applied: true };
}

/** Drops an override for the session and tells its tabs. */
export async function clearMock(userId: string, sessionId: string, id: string) {
  await saveMocks(userId, sessionId, MCP_ORIGIN, { mocks: {}, cleared: [id] });
  return { reset: true };
}

/** Turns the proxy system on or off in the session's tabs. */
export async function setEnabled(userId: string, sessionId: string, enabled: boolean) {
  await sessionChannel(userId, sessionId).emit("enabled", { enabled });
  return { enabled };
}
