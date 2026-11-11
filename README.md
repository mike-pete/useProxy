# useProxy

Mock any state in a running React page from the command line, so an LLM (or you) can work on the UI without a backend.

```sh
npm i @mike.pete/useproxy
```

```tsx
import { useProxy } from "@mike.pete/useproxy";

const { value } = useProxy({ id: "user", value: realUser, schema: userSchema });
```

The CLI ships in the same package, so there's nothing else to install:

```sh
npx @mike.pete/useproxy serve     # listens on 8008, or a free port if that's taken (--port N to pick one)
# open your app at http://localhost:5173/?useProxy=8008

npx @mike.pete/useproxy list      # every proxied value
npx @mike.pete/useproxy get user  # value, real value, override, schema as zod code
npx @mike.pete/useproxy set user '{"name":"Grace", ...}'   # validated against the schema; use - for stdin
npx @mike.pete/useproxy reset user
npx @mike.pete/useproxy disable | enable
npx @mike.pete/useproxy stop      # stop the server (--all stops every one)
```

(`bunx` works the same way. If the package is installed, the command is `useproxy`.)

Each `serve` is a session: run another on a new port for another one. With one server running the commands find it on their own; otherwise pass `--port` or set `USEPROXY_PORT`. Add `--json` for raw output.

The page connects only when the URL has `?useProxy=<port>` (or the app names a default with `configureProxy({ port })`), and not in production unless the app also calls `configureProxy({ enabled: true })` first.

## Development

`pnpm dev` runs the playground in `apps/playground`. `pnpm cli <command>` runs the CLI from source (Node 26+). `pnpm build` builds the package, and `pnpm typecheck` checks everything.
