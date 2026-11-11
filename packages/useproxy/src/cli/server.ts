import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Command, CommandResult, PageMessage, PageState, ProxyDescription, ServerMessage } from "../protocol.ts";
import { register } from "./registry.ts";

// The port a server takes when none is asked for, unless it is already in use.
export const DEFAULT_PORT = 8008;
const REPLY_TIMEOUT_MS = 3000;
// A comment line keeps idle event streams from being closed by proxies and lets a dead tab be noticed.
const PING_MS = 15_000;
const RECONNECT_MS = 1000;

/** What GET /state returns: the connected tabs, with their entries merged by id (the most recently reported wins). */
export interface ServerState {
  port: number;
  tabs: { url: string; title: string }[];
  enabled: boolean;
  entries: ProxyDescription[];
}

/** A page connected to this server: the event stream the server writes to, and what it last reported. */
interface Tab {
  events: ServerResponse;
  state?: PageState;
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString());
}

/** Starts a server on the requested port, or on DEFAULT_PORT (else any free port) when none is requested. */
export async function serve(requestedPort?: number): Promise<number> {
  const tabs = new Map<string, Tab>();
  // Overrides outlive a page reload: they are sent back to every tab that connects.
  const overrides = new Map<string, unknown>();
  const pending = new Map<string, (result: CommandResult) => void>();
  let nextRequest = 0;

  const send = (tab: Tab, message: ServerMessage) => tab.events.write(`data: ${JSON.stringify(message)}\n\n`);

  const reported = () => [...tabs.values()].flatMap((tab) => (tab.state ? [tab.state] : []));

  const state = (port: number): ServerState => {
    const states = reported();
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
    const connected = [...tabs.values()].filter((tab) => tab.state);
    if (connected.length === 0) return { ok: false, error: "No page is connected. Open it with ?useProxy=<port> in the URL." };
    const targets = connected.filter((tab) => !("id" in command) || tab.state!.entries.some((entry) => entry.id === command.id));
    if (targets.length === 0) {
      const mounted = state(0).entries.map((entry) => entry.id).join(", ") || "none";
      return { ok: false, error: `No proxy with id "${(command as { id: string }).id}". Mounted: ${mounted}` };
    }
    const results = await Promise.all(
      targets.map(
        (tab) =>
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
            send(tab, { type: "command", reqId, ...command });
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
    const url = new URL(request.url ?? "/", "http://127.0.0.1");

    // Pages talk to /page/*, from whatever origin they are served from. A browser also needs to be told that
    // reaching a local server from a public page is allowed.
    if (url.pathname.startsWith("/page/")) {
      response.setHeader("access-control-allow-origin", "*");
      response.setHeader("access-control-allow-headers", "content-type");
      response.setHeader("access-control-allow-private-network", "true");
      if (request.method === "OPTIONS") return void response.writeHead(204).end();

      const tabId = url.searchParams.get("tab");
      if (!tabId) return reply(400, { error: "Missing ?tab=." });

      if (request.method === "GET" && url.pathname === "/page/events") {
        response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
        const tab: Tab = { events: response };
        tabs.set(tabId, tab);
        response.write(`retry: ${RECONNECT_MS}\n\n`);
        send(tab, { type: "restore", overrides: Object.fromEntries(overrides) });
        const ping = setInterval(() => response.write(": ping\n\n"), PING_MS);
        request.on("close", () => {
          clearInterval(ping);
          // A reconnect may already have replaced this stream.
          if (tabs.get(tabId) === tab) tabs.delete(tabId);
        });
        return;
      }

      if (request.method === "POST" && url.pathname === "/page/message") {
        try {
          const message = (await readJson(request)) as PageMessage;
          const tab = tabs.get(tabId);
          if (message.type === "state" && tab) tab.state = message;
          else if (message.type === "result") pending.get(message.reqId)?.(message.result);
          return reply(200, { ok: true });
        } catch {
          return reply(400, { error: "Bad request." });
        }
      }
      return reply(404, { error: "Not found." });
    }

    // The CLI sends no Origin. A web page calling the control API does, so it's refused.
    if (request.headers.origin) return reply(403, { error: "Browsers can't call this API." });
    const port = (server.address() as { port: number }).port;
    if (request.method === "GET" && url.pathname === "/state") return reply(200, state(port));
    if (request.method === "POST" && url.pathname === "/command") {
      try {
        return reply(200, await dispatch((await readJson(request)) as Command));
      } catch {
        return reply(400, { ok: false, error: "Bad request." });
      }
    }
    reply(404, { error: "Not found." });
  });

  const listen = (port: number) =>
    new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
  if (requestedPort !== undefined) await listen(requestedPort);
  else await listen(DEFAULT_PORT).catch((error: NodeJS.ErrnoException) => (error.code === "EADDRINUSE" ? listen(0) : Promise.reject(error)));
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
