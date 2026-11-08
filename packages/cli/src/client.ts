import type { Command, CommandResult } from "use-proxy/protocol";
import { running } from "./registry.ts";
import type { ServerState } from "./server.ts";

export class CliError extends Error {}

/** --port, then USE_PROXY_PORT, then the only running server. */
export function resolvePort(flag: string | undefined): number {
  const given = flag ?? process.env.USE_PROXY_PORT;
  if (given) return Number(given);
  const servers = running();
  if (servers.length === 1) return servers[0].port;
  if (servers.length === 0) throw new CliError("No server is running. Start one with `use-proxy serve`.");
  throw new CliError(`Several servers are running (ports ${servers.map((server) => server.port).join(", ")}). Pick one with --port.`);
}

async function call<T>(port: number, path: string, body?: Command): Promise<T> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, body && { method: "POST", body: JSON.stringify(body) });
    return (await response.json()) as T;
  } catch {
    throw new CliError(`Can't reach a server on port ${port}.`);
  }
}

export const getState = (port: number) => call<ServerState>(port, "/state");
export const command = (port: number, body: Command) => call<CommandResult>(port, "/command", body);
