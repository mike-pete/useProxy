/** The wire format between a page (connect.ts) and a `useproxy serve` process. Pages receive `ServerMessage`s as server-sent events and send `PageMessage`s as POSTs. */

/** One proxied value, as a page reports it. */
export interface ProxyDescription {
  id: string;
  reactive: boolean;
  /** An override is held, but it only applies while the system is enabled. */
  overridden: boolean;
  proxied: unknown;
  override?: unknown;
  /** What the component is receiving right now. */
  value: unknown;
  /** The schema as zod code, if the hook has a zod v4 schema. */
  schema?: string;
}

export type Command =
  | { cmd: "set"; id: string; value: unknown }
  | { cmd: "reset"; id: string }
  | { cmd: "enable" }
  | { cmd: "disable" };

/** A tab's view of itself. */
export interface PageState {
  url: string;
  title: string;
  enabled: boolean;
  entries: ProxyDescription[];
}

export type CommandResult = { ok: true } | { ok: false; error: string; issues?: { path: string; message: string }[] };

/** Page to server. */
export type PageMessage =
  | ({ type: "state" } & PageState)
  | { type: "result"; reqId: string; result: CommandResult };

/** Server to page. */
export type ServerMessage =
  /** Sent on connect: overrides from before a reload, to apply. */
  | { type: "restore"; overrides: Record<string, unknown> }
  | ({ type: "command"; reqId: string } & Command);
