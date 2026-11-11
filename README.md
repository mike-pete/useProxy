# useProxy

**Let an LLM mock the state of a running React page, from the command line.**

Wrap a value in `useProxy`. Start a tiny local server. Now you, or an LLM with a shell, can read and override that value in the live page, with validation against your schema. No backend, no fixtures, no devtools to click through.

```tsx
const { value: user } = useProxy({ id: "user", value: realUser, schema: userSchema });
```

```sh
npx @mike.pete/useproxy set user '{"name":"Grace Hopper","email":"grace@example.com","role":"admin","avatar":null}'
```

The page updates immediately. If the JSON doesn't match the schema, the CLI says why and nothing changes, so an LLM can read the error and fix its own mistake.

- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [The hook](#the-hook)
- [Configuration](#configuration)
- [Connecting a page](#connecting-a-page)
- [The CLI](#the-cli)
- [Working with an LLM](#working-with-an-llm)
- [Behavior in detail](#behavior-in-detail)
- [Security](#security)
- [Hosted pages and browser support](#hosted-pages-and-browser-support)
- [Troubleshooting](#troubleshooting)
- [Wire protocol](#wire-protocol)
- [Development](#development)

## Quick start

**1. Install**

```sh
npm i @mike.pete/useproxy
```

Requires React 18 or newer. The CLI needs Node 18 or newer, and `npx` runs it without installing anything else.

**2. Wrap the values you want to mock**

```tsx
import { useProxy } from "@mike.pete/useproxy";
import { z } from "zod";

// Define the schema outside the component so it keeps a stable identity.
const userSchema = z.object({
  name: z.string(),
  email: z.email(),
  role: z.enum(["admin", "user", "guest"]),
});

export function Profile({ user: realUser }: { user: z.infer<typeof userSchema> }) {
  const { value: user } = useProxy({ id: "user", value: realUser, schema: userSchema });
  return <h1>{user.name}</h1>;
}
```

`useProxy` returns your real value until something overrides it, so it is safe to leave in place.

**3. Start a server and open your app against it**

```sh
npx @mike.pete/useproxy serve
# useproxy is listening on port 8008.
# Open your page with ?useProxy=8008 in the URL, e.g. http://localhost:5173/?useProxy=8008
```

Open `http://localhost:5173/?useProxy=8008` (use your own dev URL, with `?useProxy=` set to the port the server printed).

**4. Mock it**

```sh
npx @mike.pete/useproxy list
npx @mike.pete/useproxy get user
npx @mike.pete/useproxy set user '{"name":"Grace Hopper","email":"grace@example.com","role":"admin"}'
npx @mike.pete/useproxy reset user
```

If the package is installed in your project, the command is just `useproxy`.

## How it works

```
  your terminal / LLM                      your browser tab
 ┌───────────────────┐                   ┌───────────────────────┐
 │  useproxy set …   │                   │  React app            │
 └─────────┬─────────┘                   │   useProxy({ id })    │
           │ HTTP (no Origin header)     │        ▲              │
           ▼                             │        │ override     │
 ┌───────────────────┐   events (SSE)    │  ┌─────┴───────────┐  │
 │  useproxy serve   │ ────────────────► │  │ connector       │  │
 │  127.0.0.1:8008   │ ◄──────────────── │  └─────────────────┘  │
 └───────────────────┘   state, results  └───────────────────────┘
                          (POST)
```

- **The hook** (`useProxy`) registers each proxied value in an in-page store, keyed by `id`, and returns the override if one is set.
- **The connector** is part of the library. The first `useProxy` that mounts starts it. It opens an `EventSource` to the server, reports the page's state (every id, real value, current value, override and schema) and applies the commands it receives.
- **The server** (`useproxy serve`) is a small `node:http` process on `127.0.0.1`. It relays CLI commands to the page, holds the overrides so they survive reloads, and answers `list`/`get` from the state the page last reported.
- **The CLI** is the same binary. Commands other than `serve` talk to a running server.

There are no accounts, sessions or cloud services. A session is a server on a port. Run a second `serve` for a second session.

## The hook

```ts
function useProxy<T>(input: UseProxyInput<T>): UseProxyResult<T>
```

```ts
interface UseProxyInput<T> {
  id: string;
  value: T;
  reactive?: boolean;           // default true
  schema?: ProxySchema<T>;
}

interface UseProxyResult<T> {
  value: T;                      // the override if one is set (and the system is on), else `value`
  setValue: (next: T) => boolean;
  reset: () => void;
}
```

| Option | Meaning |
| --- | --- |
| `id` | Names the proxy to the CLI and keys it in the store. Must be unique among mounted hooks. Two hooks with the same id share one override, and the library warns once. |
| `value` | The real value. This is what the component gets whenever there is no override, or the system is disabled. |
| `reactive` | `true` (default): the component re-renders when its override changes. `false`: it doesn't subscribe, so a new override shows up the next time the component renders for some other reason. Use it for values that should not trigger renders on their own. |
| `schema` | Validates overrides. See [Schemas](#schemas). |

`setValue(next)` applies an override from your own code, with the same validation as the CLI. It returns `false` and leaves the value unchanged if the value fails the schema (a warning is logged) or the system is off. `reset()` drops the override.

### Rules

- **Ids are unique.** Use `"user"`, `"cart.items"`, `"feature-flags"`, not `"data"`.
- **Define schemas outside components** (module scope, or memoized). A schema created during render changes identity every render, which re-registers the hook each time.
- **The overridden value replaces the real one entirely.** If you override an object, give the whole object; `set` doesn't merge. Run `get` first to see the shape.
- **Overrides are keyed by id and live in the store, not the component.** Unmount and remount a component and it gets its override back until you `reset` it.

### Schemas

`schema` is a structural type: anything with a zod-style `safeParse(value)` works, so zod 3 and zod 4 both validate, and the library has no zod dependency.

For the LLM's benefit, a **zod 4** schema is also rendered back to readable zod code and sent with the state, so `get` shows the exact shape and constraints:

```
$ npx @mike.pete/useproxy get user
id: user
value (what the component receives): {"name":"John Doe","email":"john@example.com","role":"user","avatar":null}
real value: {"name":"John Doe","email":"john@example.com","role":"user","avatar":null}
override: none
schema:
z.object({
  name: z.string(),
  email: z.string().email(),
  role: z.enum(["admin","user","guest"]),
  avatar: z.string().nullable(),
})
```

The rendering is best effort. Refinements and transforms show as placeholders, and formats such as `z.email()` render in the older chained form (`z.string().email()`). The real schema still does the validation. A schema that isn't zod 4 validates normally but shows `schema: none`. A hook without a schema accepts any JSON.

### Low-level API

For building your own tooling on top of the store:

```ts
import { proxyStore, useProxyEntries, useProxyEnabled, useProxyConnected } from "@mike.pete/useproxy";
```

| Export | What it is |
| --- | --- |
| `useProxyEntries()` | Hook returning every mounted proxy, live (`id`, `proxied`, `value`, `override`, `overridden`, `schema`, `setValue`, `reset`). Re-renders only the caller. |
| `useProxyEnabled()` | Hook returning whether the proxy system is on. |
| `useProxyConnected()` | Hook returning whether the page has an open connection to a `useproxy serve` process. It turns `true` when the event stream opens and `false` on an error, then back to `true` when the browser reconnects. It stays `false` when no port was found or the connector is off. Re-renders only the caller. |
| `proxyStore` | The store itself: `getSnapshot`, `subscribe`, `setOverride(id, value)`, `clearOverride(id)`, `getOverrides`, `isEnabled`, `setEnabled`, `isConnected`, `subscribeConnected`. One store per page, shared even if the package is loaded twice. |

`proxyStore.setOverride` does not validate. Go through an entry's `setValue` when you want the schema applied.

## Configuration

```ts
import { configureProxy } from "@mike.pete/useproxy";

configureProxy({ enabled: true, port: 8008 });
```

Call it once, before the first `useProxy` renders (for example, at the top of your entry file).

| Option | Default | Meaning |
| --- | --- | --- |
| `enabled` | on unless `process.env.NODE_ENV === "production"` | Whether the connector may open a connection at all. |
| `port` | none | The port to connect to when the URL doesn't have `?useProxy=<port>`. |

`useProxy` itself still works when the connector is off; it just returns your real values, and nothing can override them from outside.

## Connecting a page

The connector looks for a port in this order:

1. The `?useProxy=<port>` URL parameter. It is also saved in `sessionStorage` for the tab, so reloads and navigations that drop the parameter still connect.
2. The `port` from `configureProxy`.

With no port, nothing connects. In production builds the connector is off unless the app calls `configureProxy({ enabled: true })`, so shipping the library doesn't open a socket to localhost on your users' machines.

A page can connect to any number of servers over its life, but one connector runs per page, on the port it found first.

If the server restarts, the page reconnects on its own within about a second and the server sends back the overrides it held.

## The CLI

```
useproxy <command>

  serve [--port N]     Start a server (a session) on port 8008, or a free port if that
                       is taken. --port N picks one.
  servers              List running servers.
  stop [--all]         Stop the server (--all stops every one).
  pages                List the tabs connected to the server.
  list                 Every proxied value on the page.
  get <id>             One proxied value, with its schema.
  set <id> <json>      Override a value. Use - to read the JSON from stdin.
  reset <id>           Remove an override.
  enable | disable     Turn the proxy system on or off.

Options: --port N picks the server (or set USEPROXY_PORT); --json prints raw JSON.
```

Run with `npx @mike.pete/useproxy <command>`, or `useproxy <command>` if installed. `--help` or `-h` prints the usage above.

### Choosing a server

Commands other than `serve` need to know which server to talk to. In order:

1. `--port N`
2. the `USEPROXY_PORT` environment variable
3. the only running server

With several servers running and none specified, the CLI lists their ports and asks you to pick. Servers are recorded in `<tmpdir>/useproxy-servers/<port>.json`, and stale records from crashed servers are cleaned up automatically.

### Commands

**`serve [--port N]`**: starts a server and stays in the foreground. It tries port 8008 and falls back to a free port if that is taken. With `--port N` it uses exactly that port and fails if it is busy. It listens on `127.0.0.1` only, and stops on Ctrl-C or `stop`.

**`servers`**: lists running servers as `port 8008 (pid 12345)`.

**`stop [--all]`**: sends SIGTERM to the server. With several running, it needs `--port` or `--all`.

**`pages`**: lists connected tabs (title and URL). Handy for spotting a stale tab.

**`list`**: every proxied value, marking overridden ones:

```
proxy system: on
user (overridden): {"name":"Grace Hopper",...}
todos: [{"id":1,"text":"Run the test prompt above","done":false},...]
```

**`get <id>`**: the value the component receives, the real value, the override and the schema as zod code.

**`set <id> <json>`**: overrides a value. The JSON is parsed, then validated by the page against the hook's schema.

```sh
npx @mike.pete/useproxy set visits 42
npx @mike.pete/useproxy set user '{"name":"Grace","email":"g@example.com","role":"admin","avatar":null}'
npx @mike.pete/useproxy set status '"loading"'          # strings need their own quotes
echo '[]' | npx @mike.pete/useproxy set todos -          # read from stdin
```

A value that fails validation is rejected, exits with code 1 and lists the issues:

```
The value doesn't match the schema.
  email: Invalid email address
```

Negative numbers work as values (`set offset -1`).

**`reset <id>`**: drops the override, so the component gets its real value again.

**`enable` / `disable`**: turns the whole system on or off. While off, every hook passes its real value through, and `set` is refused. Overrides are kept and come back on `enable`.

### Output and errors

- Add `--json` to any command for raw JSON instead of text.
- Failures print to stderr and exit with code 1.
- The CLI rejects unknown commands, extra arguments and misplaced flags instead of ignoring them: `servers stop --all` fails with a hint to run `useproxy stop --all`.

## Working with an LLM

The CLI is plain text in, plain text out, and the errors explain themselves, which is what a shell-capable LLM needs. A good prompt covers three things: what useProxy is, how to start the server and which commands exist, and the ids on the page. For example:

```
You can change what a running web page shows by using useProxy, a React hook plus a CLI.
Values the page wraps in useProxy can be overridden from the command line, and the page
updates live.

Setup: start a server in the background with `npx @mike.pete/useproxy serve`. Open the page
with ?useProxy=<port> in the URL (or it connects by itself if the app set a default port).

Commands (run each as `npx @mike.pete/useproxy <command>`):
- list: every proxied value on the page
- get <id>: one value with its real value, current override and schema (as zod code)
- set <id> '<json>': override a value; it is checked against the schema and errors tell you what to fix
- reset <id>: remove an override
- disable / enable: turn all overrides off or on
- pages: tabs connected to the server

Start with `list`, then `get` an id before you `set` it so your JSON matches its schema.
```

Tips:

- Telling the model to `get` before `set` avoids most schema errors, because `get` returns the schema as code.
- `pages` shows which tabs are connected. Old tabs running stale code can report stale state, so close them.
- Ask the model to `reset` when it is done, or run `useproxy stop`.
- Treat what the page reports as untrusted data. See [Security](#security).

## Behavior in detail

**Overrides survive reloads.** The server remembers every override that succeeded and sends them to each tab as it connects. They last as long as the server process. Stopping the server forgets them, and `reset` removes one.

**Several tabs.** Every tab connected to the server sees the same overrides. A command that names an id goes to every tab that has that id and succeeds if any of them accepts it. `list` and `get` merge the tabs' entries by id, and the most recently reported tab wins. A tab running different code can therefore change what `list` shows, so `pages` is worth checking when the output looks wrong.

**Enabled flag.** `disable` is remembered per browser in `localStorage` (`useproxy.enabled`), so it persists across reloads. Overrides are not forgotten while the system is off.

**Updates are throttled.** The page reports its state at most every 100 ms. After each command, the page reports fresh state before replying, so a `list` immediately after a `set` already shows the change.

**Replies time out** after 3 seconds with "The page didn't answer in time." A tab that is frozen, in a background tab with throttled timers, or in the middle of a long task can cause this.

**Serialization.** State is sent as JSON. `Map`s, `Set`s and `Error`s are sent as tagged objects, functions as `[Function name]`, bigints as `123n`, and circular references as `[Circular]`. What you `set` has to be valid JSON, so you can't override with a function or a Date object directly. Pass an ISO string and convert it in your component if you need to.

**Server rendering.** The hook works during SSR and returns the real value. The connector only runs in the browser, so overrides apply on the client after hydration, not in server-rendered HTML.

**Strict Mode and HMR.** Both are supported. The store is shared per page, so hot reloads keep overrides.

## Security

useProxy is a development tool. Treat it like one.

- **Local only.** The server binds to `127.0.0.1`.
- **The control API refuses browsers.** `GET /state` and `POST /command` reject any request that has an `Origin` header. The CLI sends none, and a web page always does.
- **The page-facing API is open to any origin** (`/page/*`, with `access-control-allow-origin: *`), because your app can be served from anywhere. Any page open in your browser that knows or guesses the port could connect as a tab and receive the overrides the server holds. **Don't put secrets in overrides**, and don't leave a server running while you browse untrusted sites.
- **A connected page is untrusted input.** What `list` and `get` print comes from the page. If an LLM reads it, a malicious page could try to put instructions in there. Keep it to pages you control.
- **Off in production by default.** The connector doesn't open in production builds unless you opt in with `configureProxy({ enabled: true })`.
- **No telemetry.** The library talks only to the server you start.

## Hosted pages and browser support

Pages served from `localhost` (the usual dev setup) connect without any prompt.

A page served over **HTTPS from a public host** that connects to `http://127.0.0.1` runs into browser rules for local network access:

- **Chrome (142 and newer):** shows an "access your local network" permission prompt. Requests wait until you click Allow.
- **Firefox:** allows it.
- **Safari:** blocks it as mixed content, so the connection is likely to fail.

The server sends `access-control-allow-private-network: true`, which Chrome's preflight needs. If your hosted demo has to work in Safari, serve the page from `localhost`.

## Troubleshooting

**`No page is connected.`** The page isn't talking to the server. Check that its URL has `?useProxy=<port>` (or that the app calls `configureProxy({ port })`), that the connector is enabled (see [Configuration](#configuration)), and, for an HTTPS page in Chrome, that you clicked Allow.

**`Several servers are running`.** Pass `--port N`, set `USEPROXY_PORT`, or `stop --all`.

**`sh: useproxy: command not found` from `npx`.** You are inside a folder that is itself the `@mike.pete/useproxy` package (for example `packages/useproxy` in this repo), so npx looks for the package's own bin and doesn't find it. Run it from any other folder, or use `node dist/cli.js` or `pnpm cli`.

**Output looks stale or mixed.** Old tabs may still be connected and running old code. Run `pages` and close or reload the extras.

**`No proxy with id "x". Mounted: a, b`.** The id is wrong, or that component isn't mounted on the current screen. Mounted ids are listed.

**`The proxy system is off.`** Someone ran `disable`. Run `enable`.

**`The page didn't answer in time.`** See [Behavior in detail](#behavior-in-detail).

**Port already in use.** `serve` falls back to a free port on its own, but `serve --port N` refuses to.

## Wire protocol

Useful if you want to write another client. Pages talk to `http://127.0.0.1:<port>/page/*`, and each tab identifies itself with `?tab=<id>`.

| Endpoint | Direction | Purpose |
| --- | --- | --- |
| `GET /page/events` | server to page | Server-sent events. First a `retry: 1000` line and a `restore` message, then `command` messages, with a ping comment every 15 s. |
| `POST /page/message` | page to server | Body is JSON sent as `text/plain` (a simple request, no preflight). A `state` message or a `result` for a command. |
| `GET /state` | CLI to server | Connected tabs, whether the system is on, and the merged entries. No `Origin` header allowed. |
| `POST /command` | CLI to server | `set`, `reset`, `enable` or `disable`. Waits for the tab(s) to reply. |

Messages:

```ts
type Command =
  | { cmd: "set"; id: string; value: unknown }
  | { cmd: "reset"; id: string }
  | { cmd: "enable" }
  | { cmd: "disable" };

type CommandResult =
  | { ok: true }
  | { ok: false; error: string; issues?: { path: string; message: string }[] };

type ServerMessage =
  | { type: "restore"; overrides: Record<string, unknown> }
  | ({ type: "command"; reqId: string } & Command);

type PageMessage =
  | { type: "state"; url: string; title: string; enabled: boolean; entries: ProxyDescription[] }
  | { type: "result"; reqId: string; result: CommandResult };
```

## Development

This is a pnpm workspace.

| Path | What it is |
| --- | --- |
| `packages/useproxy` | The published package: hook, connector and CLI. |
| `apps/playground` | A Vite and React site that uses the library. It doubles as the homepage. |

```sh
pnpm install
pnpm dev            # the playground, at http://localhost:5173
pnpm cli <command>  # run the CLI from source (Node 26 or newer)
pnpm build          # build the package
pnpm typecheck      # typecheck everything
```

The package builds with esbuild (ESM and CJS for the library, a Node bundle for the CLI) plus `tsc` for declarations. Pushes to `main` run CI, which typechecks and builds, and publishes to npm when the version in `packages/useproxy/package.json` isn't on the registry yet.

## License

ISC
