import { connectorEnabled } from "./config";
import { describe, replacer } from "./describe";
import type { Command, CommandResult, PageMessage, ServerMessage } from "./protocol";
import { proxyStore } from "./store";

const PORT_PARAM = "useProxy";
const PORT_KEY = "use-proxy.port";
const RECONNECT_MS = 1000;
// State is reported at most this often.
const THROTTLE_MS = 100;

/** The port comes from `?useProxy=<port>`, and is remembered for the tab so a reload or navigation that drops the param still connects. */
function readPort(): number | undefined {
  try {
    const fromUrl = new URLSearchParams(location.search).get(PORT_PARAM);
    if (fromUrl) sessionStorage.setItem(PORT_KEY, fromUrl);
    const port = Number(fromUrl ?? sessionStorage.getItem(PORT_KEY));
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : undefined;
  } catch {
    return undefined;
  }
}

function run(command: Command): CommandResult {
  switch (command.cmd) {
    case "enable":
    case "disable":
      proxyStore.setEnabled(command.cmd === "enable");
      return { ok: true };
    case "set":
    case "reset": {
      const entry = proxyStore.getSnapshot().find((candidate) => candidate.id === command.id);
      if (!entry) {
        const mounted = proxyStore.getSnapshot().map((candidate) => candidate.id).join(", ") || "none";
        return { ok: false, error: `No proxy with id "${command.id}". Mounted: ${mounted}` };
      }
      if (command.cmd === "reset") {
        entry.reset();
        return { ok: true };
      }
      if (!proxyStore.isEnabled()) return { ok: false, error: "The proxy system is off. Run `use-proxy enable` first." };
      const parsed = entry.schema?.safeParse(command.value);
      if (parsed && !parsed.success) {
        const issues = parsed.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message }));
        return { ok: false, error: "The value doesn't match the schema.", issues };
      }
      entry.setValue(command.value);
      return { ok: true };
    }
  }
}

let started = false;

/** Opens the connection to `use-proxy serve` if the URL names a port and the connector is enabled. Safe to call repeatedly. */
export function startConnector(): void {
  if (started || typeof window === "undefined" || !connectorEnabled()) return;
  const port = readPort();
  if (!port) return;
  started = true;

  let socket: WebSocket;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const send = (message: PageMessage) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message, replacer()));
  };

  const sendState = () => {
    timer = undefined;
    send({
      type: "state",
      url: location.href,
      title: document.title,
      enabled: proxyStore.isEnabled(),
      entries: proxyStore.getSnapshot().map(describe),
    });
  };

  const schedule = () => {
    timer ??= setTimeout(sendState, THROTTLE_MS);
  };

  proxyStore.subscribe(schedule);
  proxyStore.subscribeEnabled(schedule);

  const connect = () => {
    socket = new WebSocket(`ws://127.0.0.1:${port}`);
    socket.onopen = sendState;
    socket.onmessage = (event) => {
      const message: ServerMessage = JSON.parse(event.data);
      if (message.type === "restore") {
        for (const [id, value] of Object.entries(message.overrides)) proxyStore.setOverride(id, value);
      } else {
        let result: CommandResult;
        try {
          result = run(message);
        } catch (error) {
          result = { ok: false, error: error instanceof Error ? error.message : String(error) };
        }
        // Fresh state goes first, so a `list` right after the reply sees the change.
        clearTimeout(timer);
        sendState();
        send({ type: "result", reqId: message.reqId, result });
      }
    };
    socket.onclose = () => setTimeout(connect, RECONNECT_MS);
  };
  connect();
}
