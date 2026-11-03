import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { clearMock, setEnabled, setMock } from "./actions";
import { listSessions, readProxies, resolveSession } from "./sessions";

const page = z.string().optional().describe("Which session to use (see list_pages). Defaults to the most recently active.");
const id = z.string().describe("The id passed to useProxy (see list_proxies).");

export function createMcpServer(userId: string): McpServer {
  const server = new McpServer({ name: "use-proxy", version: "0.0.0" });

  // Turns a result or failure into an MCP tool result.
  const respond = async (run: () => Promise<unknown>) => {
    try {
      return { content: [{ type: "text" as const, text: JSON.stringify(await run(), null, 2) }] };
    } catch (error) {
      return { isError: true, content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }] };
    }
  };
  // Reads come from what the tab last mirrored to Redis. Writes go to Redis too, and the session's tabs pick them up.
  const read = (page?: string) => respond(async () => readProxies(userId, await resolveSession(userId, page)));

  server.registerTool(
    "list_pages",
    {
      title: "List active sessions",
      description: "The active browser sessions (tabs) running useProxy, most recent first.",
      annotations: { readOnlyHint: true },
    },
    () => respond(() => listSessions(userId)),
  );

  server.registerTool(
    "list_proxies",
    {
      title: "List proxied values",
      description:
        "Every value currently proxied with useProxy on the page: its real value, any override, and its schema. Also says whether the proxy system is enabled.",
      inputSchema: { page },
      annotations: { readOnlyHint: true },
    },
    ({ page }) => read(page),
  );

  server.registerTool(
    "get_proxy",
    {
      title: "Get one proxied value",
      description: "One proxied value: the real value passed to useProxy, the override if one is held, and what the component is receiving.",
      inputSchema: { id, page },
      annotations: { readOnlyHint: true },
    },
    ({ id, page }) =>
      respond(async () => {
        const { proxies } = await readProxies(userId, await resolveSession(userId, page));
        const entry = proxies.find((candidate) => candidate.id === id);
        if (!entry) throw new Error(`No proxy with id "${id}". Mounted: ${proxies.map((proxy) => proxy.id).join(", ") || "none"}`);
        return entry;
      }),
  );

  server.registerTool(
    "set_proxy",
    {
      title: "Override a proxied value",
      description:
        "Replace what the component receives with mock data, as the devtools editor does. The value is checked against the proxy's schema first; if it fails, nothing is applied and the issues are returned. Fails while the proxy system is off.",
      inputSchema: { id, value: z.unknown().describe("The new value, as JSON."), page },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    ({ id, value, page }) => respond(async () => setMock(userId, await resolveSession(userId, page), id, value)),
  );

  server.registerTool(
    "reset_proxy",
    {
      title: "Remove an override",
      description: "Drop the override so the component gets the real value again.",
      inputSchema: { id, page },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    ({ id, page }) => respond(async () => clearMock(userId, await resolveSession(userId, page), id)),
  );

  server.registerTool(
    "set_enabled",
    {
      title: "Turn the proxy system on or off",
      description: "When off, every hook returns its real value and no override applies. Overrides are kept and come back when it's turned on.",
      inputSchema: { enabled: z.boolean(), page },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    ({ enabled, page }) => respond(async () => setEnabled(userId, await resolveSession(userId, page), enabled)),
  );

  return server;
}
