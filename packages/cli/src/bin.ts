#!/usr/bin/env node
import { parseArgs } from "node:util";
import { CliError, command, getState, resolvePort } from "./client.ts";
import { running } from "./registry.ts";
import { serve } from "./server.ts";

const USAGE = `use-proxy <command>

  serve [--port N]     Start a server (a session). Picks a free port unless given one.
  servers              List running servers.
  pages                List the tabs connected to the server.
  list                 Every proxied value on the page.
  get <id>             One proxied value, with its schema.
  set <id> <json>      Override a value. Use - to read the JSON from stdin.
  reset <id>           Remove an override.
  enable | disable     Turn the proxy system on or off.

Options: --port N picks the server (or set USE_PROXY_PORT); --json prints raw JSON.`;

// A negative number is a JSON value, not a flag: everything from it on is positional.
const argv = process.argv.slice(2);
const negative = argv.findIndex((arg) => /^-\d/.test(arg));
if (negative !== -1) argv.splice(negative, 0, "--");

const { values, positionals } = parseArgs({
  args: argv,
  allowPositionals: true,
  options: { port: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } },
});
const [name, id, raw] = positionals;

const print = (data: unknown, text: () => string) => console.log(values.json ? JSON.stringify(data, null, 2) : text());
const show = (value: unknown) => JSON.stringify(value) ?? "undefined";

async function readStdin() {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}

/** Prints the outcome of a command and sets the exit code. */
function report(result: Awaited<ReturnType<typeof command>>, success: string) {
  if (values.json) console.log(JSON.stringify(result, null, 2));
  else if (result.ok) console.log(success);
  else {
    console.error(result.error);
    for (const issue of result.issues ?? []) console.error(`  ${issue.path || "(root)"}: ${issue.message}`);
  }
  if (!result.ok) process.exitCode = 1;
}

function needId(): string {
  if (!id) throw new CliError(`Missing the proxy id.\n\n${USAGE}`);
  return id;
}

async function main() {
  if (!name || values.help) return console.log(USAGE);

  if (name === "serve") {
    const port = await serve(values.port ? Number(values.port) : 0);
    console.log(`use-proxy is listening on port ${port}.\nOpen your page with ?useProxy=${port} in the URL, e.g. http://localhost:5173/?useProxy=${port}`);
    return;
  }
  if (name === "servers") {
    const servers = running();
    return print(servers, () => servers.map((server) => `port ${server.port} (pid ${server.pid})`).join("\n") || "No servers are running.");
  }

  const port = resolvePort(values.port);
  switch (name) {
    case "pages": {
      const { tabs } = await getState(port);
      return print(tabs, () => tabs.map((tab) => `${tab.title || "(untitled)"}  ${tab.url}`).join("\n") || "No page is connected.");
    }
    case "list": {
      const state = await getState(port);
      return print(state, () =>
        [
          `proxy system: ${state.enabled ? "on" : "off"}`,
          ...state.entries.map((entry) => `${entry.id}${entry.overridden ? " (overridden)" : ""}: ${show(entry.value)}`),
        ].join("\n"),
      );
    }
    case "get": {
      const entry = (await getState(port)).entries.find((candidate) => candidate.id === needId());
      if (!entry) throw new CliError(`No proxy with id "${id}". Run \`use-proxy list\`.`);
      return print(entry, () =>
        [
          `id: ${entry.id}`,
          `value (what the component receives): ${show(entry.value)}`,
          `real value: ${show(entry.proxied)}`,
          entry.overridden ? `override: ${show(entry.override)}` : "override: none",
          `schema:\n${entry.schema ?? "none"}`,
        ].join("\n"),
      );
    }
    case "set": {
      const text = raw === "-" ? await readStdin() : raw;
      if (text === undefined) throw new CliError("Missing the JSON value.");
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        throw new CliError("The value isn't valid JSON. Quote strings: '\"hello\"'.");
      }
      return report(await command(port, { cmd: "set", id: needId(), value }), `Set ${id}.`);
    }
    case "reset":
      return report(await command(port, { cmd: "reset", id: needId() }), `Reset ${id}.`);
    case "enable":
    case "disable":
      return report(await command(port, { cmd: name }), `Proxy system ${name}d.`);
    default:
      throw new CliError(`Unknown command "${name}".\n\n${USAGE}`);
  }
}

main().catch((error) => {
  console.error(error instanceof CliError ? error.message : error);
  process.exit(1);
});
