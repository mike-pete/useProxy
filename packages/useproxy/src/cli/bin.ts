#!/usr/bin/env node
import { parseArgs } from "node:util";
import { CliError, command, getState, resolvePort } from "./client.ts";
import { running } from "./registry.ts";
import { DEFAULT_PORT, serve } from "./server.ts";

const USAGE = `useproxy <command>

  serve [--port N]     Start a server (a session) on port ${DEFAULT_PORT}, or a free port if that\n                       is taken. --port N picks one.
  servers              List running servers.
  stop [--all]         Stop the server (--all stops every one).
  pages                List the tabs connected to the server.
  list                 Every proxied value on the page.
  get <id>             One proxied value, with its schema.
  set <id> <json>      Override a value. Use - to read the JSON from stdin.
  reset <id>           Remove an override.
  enable | disable     Turn the proxy system on or off.

Options: --port N picks the server (or set USEPROXY_PORT); --json prints raw JSON.`;

// A negative number is a JSON value, not a flag: everything from it on is positional.
const argv = process.argv.slice(2);
const negative = argv.findIndex((arg) => /^-\d/.test(arg));
if (negative !== -1) argv.splice(negative, 0, "--");

const { values, positionals } = parseArgs({
  args: argv,
  allowPositionals: true,
  options: { port: { type: "string" }, all: { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } },
});
const [name, id, raw] = positionals;

/** How many positional arguments each command takes. */
const ARGS: Record<string, number> = { serve: 0, servers: 0, stop: 0, pages: 0, list: 0, get: 1, set: 2, reset: 1, enable: 0, disable: 0 };

/** Rejects an unknown command, extra arguments and flags that don't belong, instead of ignoring them. */
function validate() {
  if (!name) return;
  if (!(name in ARGS)) throw new CliError(`Unknown command "${name}".\n\n${USAGE}`);
  const extra = positionals.slice(1 + ARGS[name]);
  if (extra.length > 0) {
    const hint = extra[0] in ARGS ? ` Did you mean \`useproxy ${argv.slice(argv.indexOf(name) + 1).join(" ")}\`?` : "";
    throw new CliError(`"${name}" doesn't take "${extra.join(" ")}".${hint}\n\n${USAGE}`);
  }
  if (values.all && name !== "stop") throw new CliError(`--all only works with stop.\n\n${USAGE}`);
}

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
  validate();

  if (name === "serve") {
    const port = await serve(values.port ? Number(values.port) : undefined);
    console.log(`useproxy is listening on port ${port}.\nOpen your page with ?useProxy=${port} in the URL, e.g. http://localhost:5173/?useProxy=${port}`);
    return;
  }
  if (name === "servers") {
    const servers = running();
    return print(servers, () => servers.map((server) => `port ${server.port} (pid ${server.pid})`).join("\n") || "No servers are running.");
  }

  if (name === "stop") {
    const servers = running();
    const given = values.port ?? process.env.USEPROXY_PORT;
    if (servers.length === 0) throw new CliError("No server is running.");
    if (!values.all && !given && servers.length > 1) {
      throw new CliError(`Several servers are running (ports ${servers.map((server) => server.port).join(", ")}). Pick one with --port, or stop them all with --all.`);
    }
    const targets = values.all || !given ? servers : servers.filter((server) => server.port === Number(given));
    if (targets.length === 0) throw new CliError(`No server is running on port ${given}.`);
    for (const { port, pid } of targets) {
      process.kill(pid, "SIGTERM");
      console.log(`Stopped the server on port ${port}.`);
    }
    return;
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
      if (!entry) throw new CliError(`No proxy with id "${id}". Run \`useproxy list\`.`);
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
