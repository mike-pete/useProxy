import { channelFor, userPrefix } from "@/shared/channel";
import type { MocksChange, ProxyDescription } from "@/shared/sync";
import { realtime, redis } from "./realtime";

const SESSION_TTL_SECS = 60;
const MOCKS_TTL_SECS = 24 * 60 * 60;

// Sessions that haven't reported in since this time are gone.
const staleBefore = () => Date.now() - SESSION_TTL_SECS * 1000;

const key = {
  // The live sessions of a user, scored by when each last reported in.
  sessions: (userId: string) => `${userPrefix(userId)}sessions`,
  meta: (userId: string, sessionId: string) => `${userPrefix(userId)}meta:${sessionId}`,
  proxies: (userId: string, sessionId: string) => `${userPrefix(userId)}proxies:${sessionId}`,
  mocks: (userId: string, sessionId: string) => `${userPrefix(userId)}mocks:${sessionId}`,
};

export interface SessionMeta {
  id: string;
  url: string;
  title: string;
  lastSeen: string;
}

/** Marks a tab as alive and keeps everything it stored alive too. Each key expires on its own if the tab stops calling this. */
export async function heartbeat(userId: string, sessionId: string, info: { url?: string; title?: string }) {
  const meta = key.meta(userId, sessionId);
  const sessions = key.sessions(userId);
  const pipeline = redis.pipeline();
  pipeline.hset(meta, { url: info.url ?? "", title: info.title ?? "", lastSeen: new Date().toISOString() });
  pipeline.expire(meta, SESSION_TTL_SECS);
  pipeline.zadd(sessions, { score: Date.now(), member: sessionId });
  pipeline.expire(sessions, SESSION_TTL_SECS);
  pipeline.expire(key.proxies(userId, sessionId), SESSION_TTL_SECS);
  pipeline.expire(key.mocks(userId, sessionId), MOCKS_TTL_SECS);
  await pipeline.exec();
}

export interface Mirror {
  enabled: boolean;
  proxies: ProxyDescription[];
}

export const sessionChannel = (userId: string, sessionId: string) => realtime.channel(channelFor(userId, sessionId));

/**
 * Stores an override change and tells the session's tabs (`origin` made it; that tab ignores its own).
 * A tab's report also replaces its mirrored entries, in the same pipeline. Overrides are stored as JSON text,
 * because a plain string like "420" would otherwise come back as the number 420.
 * A failed broadcast fails the call. The change is already saved, so a tab that retries just sends it again.
 */
export async function saveMocks(userId: string, sessionId: string, origin: string, { mocks, cleared }: MocksChange, mirror?: Mirror) {
  const mocksKey = key.mocks(userId, sessionId);
  const changed = Object.keys(mocks).length > 0 || cleared.length > 0;
  const pipeline = redis.pipeline();
  if (mirror) pipeline.set(key.proxies(userId, sessionId), mirror, { ex: SESSION_TTL_SECS });
  if (Object.keys(mocks).length > 0) {
    pipeline.hset(mocksKey, Object.fromEntries(Object.entries(mocks).map(([id, value]) => [id, JSON.stringify(value)])));
  }
  if (cleared.length > 0) pipeline.hdel(mocksKey, ...cleared);
  if (changed) pipeline.expire(mocksKey, MOCKS_TTL_SECS);
  await pipeline.exec();
  if (changed) await sessionChannel(userId, sessionId).emit("mocks", { origin, mocks, cleared });
}

export async function getMocks(userId: string, sessionId: string): Promise<Record<string, unknown>> {
  return (await redis.hgetall<Record<string, unknown>>(key.mocks(userId, sessionId))) ?? {};
}

export async function listSessions(userId: string): Promise<SessionMeta[]> {
  const sessions = key.sessions(userId);
  // Drops sessions that stopped reporting in, then lists the rest, most recent first.
  const [, ids] = await redis
    .pipeline()
    .zremrangebyscore(sessions, 0, staleBefore())
    .zrange<string[]>(sessions, 0, -1, { rev: true })
    .exec<[number, string[]]>();
  if (ids.length === 0) return [];

  const lookup = redis.pipeline();
  for (const id of ids) lookup.hgetall(key.meta(userId, id));
  const metas = await lookup.exec<(Record<string, string> | null)[]>();
  return ids.flatMap((id, i) => {
    const meta = metas[i];
    return meta ? [{ id, url: meta.url ?? "", title: meta.title ?? "", lastSeen: meta.lastSeen ?? "" }] : [];
  });
}

/** The session a tool call is for: the named one, or the most recently seen. */
export async function resolveSession(userId: string, sessionId?: string): Promise<string> {
  if (sessionId) {
    const lastSeen = await redis.zscore(key.sessions(userId), sessionId);
    if (lastSeen !== null && lastSeen > staleBefore()) return sessionId;
  }
  const sessions = await listSessions(userId);
  if (sessionId) throw new Error(`No active session "${sessionId}". Active: ${sessions.map((session) => session.id).join(", ") || "none"}`);
  if (!sessions[0]) throw new Error("No active session. Open the app in a browser with the useProxy devtools, then try again.");
  return sessions[0].id;
}

/** What the tab last mirrored: every proxied entry and whether the system is enabled. */
export async function readProxies(userId: string, sessionId: string): Promise<Mirror> {
  const mirror = await redis.get<Mirror>(key.proxies(userId, sessionId));
  if (!mirror) throw new Error(`Session ${sessionId} hasn't reported its state yet, or its tab is asleep. Try again in a moment.`);
  return mirror;
}
