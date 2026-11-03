import { channelFor } from "@/shared/channel";
import { realtime, redis } from "./realtime";

const SESSION_TTL_SECS = 60;
const MOCKS_TTL_SECS = 24 * 60 * 60;
const RESULT_TTL_SECS = 30;
const TIMEOUT_MS = 5000;
const POLL_MS = 100;

const key = {
  meta: (userId: string, sessionId: string) => `u:${userId}:meta:${sessionId}`,
  proxies: (userId: string, sessionId: string) => `u:${userId}:proxies:${sessionId}`,
  mocks: (userId: string, sessionId: string) => `u:${userId}:mocks:${sessionId}`,
  result: (userId: string, commandId: string) => `u:${userId}:result:${commandId}`,
};

export interface SessionMeta {
  id: string;
  url: string;
  title: string;
  lastSeen: string;
}

interface Outcome {
  result?: unknown;
  error?: string;
}

/** Marks a tab as alive. The key expires on its own if the tab stops calling this. */
export async function heartbeat(userId: string, sessionId: string, info: { url?: string; title?: string }) {
  const meta = key.meta(userId, sessionId);
  await redis.hset(meta, { url: info.url ?? "", title: info.title ?? "", lastSeen: new Date().toISOString() });
  await redis.expire(meta, SESSION_TTL_SECS);
}

/** Stores the tab's mirrored entries, and updates which overrides it is holding. */
export async function sync(
  userId: string,
  sessionId: string,
  body: { proxies: Record<string, unknown>; enabled: boolean; mocks: Record<string, unknown>; cleared: string[] },
) {
  const proxies = key.proxies(userId, sessionId);
  const mocks = key.mocks(userId, sessionId);
  const pipeline = redis.pipeline();
  pipeline.del(proxies);
  pipeline.hset(proxies, { ...body.proxies, __enabled: body.enabled });
  pipeline.expire(proxies, SESSION_TTL_SECS);
  if (Object.keys(body.mocks).length > 0) pipeline.hset(mocks, body.mocks);
  if (body.cleared.length > 0) pipeline.hdel(mocks, ...body.cleared);
  pipeline.expire(mocks, MOCKS_TTL_SECS);
  await pipeline.exec();
}

export async function getMocks(userId: string, sessionId: string): Promise<Record<string, unknown>> {
  return (await redis.hgetall<Record<string, unknown>>(key.mocks(userId, sessionId))) ?? {};
}

export async function listSessions(userId: string): Promise<SessionMeta[]> {
  const prefix = key.meta(userId, "");
  const sessions: SessionMeta[] = [];
  let cursor = "0";
  do {
    const [next, keys] = await redis.scan(cursor, { match: `${prefix}*`, count: 100 });
    cursor = next;
    for (const metaKey of keys) {
      const meta = await redis.hgetall<Record<string, string>>(metaKey);
      if (meta) sessions.push({ id: metaKey.slice(prefix.length), url: meta.url ?? "", title: meta.title ?? "", lastSeen: meta.lastSeen ?? "" });
    }
  } while (cursor !== "0");
  return sessions.sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
}

/** The session a tool call is for: the named one, or the most recently seen. */
export async function resolveSession(userId: string, sessionId?: string): Promise<string> {
  const sessions = await listSessions(userId);
  if (sessionId) {
    if (!sessions.some((session) => session.id === sessionId)) {
      throw new Error(`No active session "${sessionId}". Active: ${sessions.map((session) => session.id).join(", ") || "none"}`);
    }
    return sessionId;
  }
  if (!sessions[0]) throw new Error("No active session. Open the app in a browser with the useProxy devtools, then try again.");
  return sessions[0].id;
}

/** What the tab last mirrored: every proxied entry and whether the system is enabled. */
export async function readProxies(userId: string, sessionId: string) {
  const stored = (await redis.hgetall<Record<string, unknown>>(key.proxies(userId, sessionId))) ?? {};
  const { __enabled, ...entries } = stored;
  return { enabled: Boolean(__enabled), proxies: Object.values(entries) };
}

/** Sends a command to the tab and waits for its answer. */
export async function command(userId: string, sessionId: string, method: string, params: Record<string, unknown>): Promise<unknown> {
  const commandId = crypto.randomUUID();
  await realtime.channel(channelFor(userId, sessionId)).emit("command", { commandId, method, params });

  const resultKey = key.result(userId, commandId);
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    const outcome = await redis.get<Outcome>(resultKey);
    if (outcome) {
      void redis.del(resultKey);
      if (outcome.error !== undefined) throw new Error(outcome.error);
      return outcome.result;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`Session ${sessionId} didn't respond within ${TIMEOUT_MS / 1000}s (is the tab in the background?)`);
}

export async function storeResult(userId: string, commandId: string, outcome: Outcome) {
  await redis.set(key.result(userId, commandId), outcome, { ex: RESULT_TTL_SECS });
}
