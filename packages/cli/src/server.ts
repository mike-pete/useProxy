import { createServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import type { Command, CommandResult, PageMessage, PageState, ProxyDescription, ServerMessage } from "use-proxy/protocol";
import { register } from "./registry.ts";

const REPLY_TIMEOUT_MS = 3000;

/** What GET /state returns: the connected tabs, with their entries merged by id (the most recently reported wins). */
export interface ServerState {
  port: number;
  tabs: { url: string; title: string }[];
  enabled: boolean;
  entries: ProxyDescription[];
}

export async function serve(requestedPort: number): Promise<number> {
  const tabs = new Map<WebSocket, PageState>();
  // Overrides outlive a page reload: they are sent back to every tab that connects.
  const overrides = new Map<string, unknown>();
  const pending = new Map<string, (result: CommandResult) => void>();
  let nextRequest = 0;

  const send = (socket: WebSocket, message: ServerMessage) => socket.send(JSON.stringify(message));

  const state = (port: number): ServerState => {
    const states = [...tabs.values()];
    const entries = new Map<string, ProxyDescription>();
    for (const tab of states) for (const entry of tab.entries) entries.set(entry.id, entry);
    return {
      port,
      tabs: states.map(({ url, title }) => ({ url, title })),
      enabled: states.at(-1)?.enabled ?? true,
      entries: [...entries.values()],
    };
  };

  /** Asks every tab that can handle the command, and waits for all of them. */
  async function dispatch(command: Command): Promise<CommandResult> {
    const targets = [...tabs].filter(([, tab]) => !("id" in command) || tab.entries.some((entry) => entry.id === command.id));
    if (tabs.size === 0) return { ok: false, error: "No page is connected. Open it with ?useProxy=<port> in the URL." };
    if (targets.length === 0) {
      const mounted = state(0).entries.map((entry) => entry.id).join(", ") || "none";
      return { ok: false, error: `No proxy with id "${(command as { id: string }).id}". Mounted: ${mounted}` };
    }
    const results = await Promise.all(
      targets.map(
        ([socket]) =>
          new Promise<CommandResult>((resolve) => {
            const reqId = String(nextRequest++);
            const timer = setTimeout(() => {
              pending.delete(reqId);
              resolve({ ok: false, error: "The page didn't answer in time." });
            }, REPLY_TIMEOUT_MS);
            pending.set(reqId, (result) => {
              clearTimeout(timer);
              resolve(result);
            });
            send(socket, { type: "command", reqId, ...command });
          }),
      ),
    );
    const result = results.find((candidate) => candidate.ok) ?? results[0];
    if (result.ok && command.cmd === "set") overrides.set(command.id, command.value);
    if (result.ok && command.cmd === "reset") overrides.delete(command.id);
    return result;
  }

  const server = createServer(async (request, response) => {
    const reply = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    // The CLI sends no Origin. A web page calling this API does, so it's refused.
    if (request.headers.origin) return reply(403, { error: "Browsers can't call this API." });
    const port = (server.address() as { port: number }).port;
    if (request.method === "GET" && request.url === "/state") return reply(200, state(port));
    if (request.method === "POST" && request.url === "/command") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      try {
        return reply(200, await dispatch(JSON.parse(Buffer.concat(chunks).toString())));
      } catch {
        return reply(400, { ok: false, error: "Bad request." });
      }
    }
    reply(404, { error: "Not found." });
  });

  const sockets = new WebSocketServer({ server });
  sockets.on("connection", (socket) => {
    send(socket, { type: "restore", overrides: Object.fromEntries(overrides) });
    socket.on("message", (data) => {
      const message: PageMessage = JSON.parse(data.toString());
      if (message.type === "state") tabs.set(socket, message);
      else pending.get(message.reqId)?.(message.result);
    });
    socket.on("close", () => tabs.delete(socket));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(requestedPort, "127.0.0.1", resolve);
  });
  const port = (server.address() as { port: number }).port;
  const unregister = register({ port, pid: process.pid });
  const stop = () => {
    unregister();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  return port;
}
