import { configuredPort, connectorEnabled } from "./config";
import { describe, replacer } from "./describe";
import type { Command, CommandResult, PageMessage, ServerMessage } from "./protocol";
import { proxyStore } from "./store";

const PORT_PARAM = "useProxy";
const PORT_KEY = "useproxy.port";
// State is reported at most this often.
const THROTTLE_MS = 100;

/** The port comes from `?useProxy=<port>`, and is remembered for the tab so a reload or navigation that drops the param still connects. Failing both, configureProxy's. */
function readPort(): number | undefined {
  try {
    const fromUrl = new URLSearchParams(location.search).get(PORT_PARAM);
    if (fromUrl) sessionStorage.setItem(PORT_KEY, fromUrl);
    const port = Number(fromUrl ?? sessionStorage.getItem(PORT_KEY) ?? configuredPort());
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
      if (!proxyStore.isEnabled()) return { ok: false, error: "The proxy system is off. Run `useproxy enable` first." };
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

/** Opens the connection to `useproxy serve` if the URL names a port and the connector is enabled. Safe to call repeatedly. */
export function startConnector(): void {
  if (started || typeof window === "undefined" || !connectorEnabled()) return;
  const port = readPort();
  if (!port) return;
  started = true;

  // Commands and restored overrides arrive on an event stream; everything the page reports goes out as a POST.
  // The server tells tabs apart by this id.
  const tab = Math.random().toString(36).slice(2);
  const origin = `http://127.0.0.1:${port}/page`;
  const events = new EventSource(`${origin}/events?tab=${tab}`);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const send = (message: PageMessage) =>
    // text/plain keeps this a simple request, so the browser doesn't send a preflight first.
    fetch(`${origin}/message?tab=${tab}`, { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify(message, replacer()) }).catch(() => {});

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

  // Fires again whenever the browser reconnects after the server restarts.
  events.onopen = () => {
    proxyStore.setConnected(true);
    sendState();
  };
  // EventSource retries on its own, so an error means the server is gone for now.
  events.onerror = () => proxyStore.setConnected(false);
  events.onmessage = (event) => {
    const message: ServerMessage = JSON.parse(event.data);
    if (message.type === "restore") {
      for (const [id, value] of Object.entries(message.overrides)) proxyStore.setOverride(id, value);
      return;
    }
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
  };
}
