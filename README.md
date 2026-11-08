# useProxy

Mock any state in a running React page from the command line, so an LLM (or you) can work on the UI without a backend.

```tsx
const { value } = useProxy({ id: "user", value: realUser, schema: userSchema });
```

```sh
pnpm cli serve                     # prints a port, e.g. 4747 (--port N to pick one)
# open your app at http://localhost:5173/?useProxy=4747

pnpm cli list                      # every proxied value
pnpm cli get user                  # value, real value, override, schema as zod code
pnpm cli set user '{"name":"Grace", ...}'   # validated against the schema; use - for stdin
pnpm cli reset user
pnpm cli disable | enable
```

Each `serve` is a session: run another on a new port for another one. With one server running the commands find it on their own; otherwise pass `--port` or set `USE_PROXY_PORT`. Add `--json` for raw output.

The page connects only when the URL has `?useProxy=<port>`, and not in production unless the app calls `configureProxy({ enabled: true })` first.

`pnpm dev` runs the playground in `apps/playground`.
