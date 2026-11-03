import { authenticate } from "@/server/auth";
import { getMocks, heartbeat, isSafeId, sync } from "@/server/sessions";

const MAX_BODY_CHARS = 1_000_000;

interface Body {
  sessionId: string;
  url?: string;
  title?: string;
  // Absent on a bare heartbeat, which is what keeps the session alive.
  state?: { proxies: Record<string, unknown>; enabled: boolean; mocks: Record<string, unknown>; cleared: string[] };
}

// A tab reports in: it is alive, and (when something changed) what it currently holds.
export async function POST(request: Request) {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;

  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) return new Response("Too large", { status: 413 });
  const body = JSON.parse(text) as Body;
  if (!isSafeId(body.sessionId)) return new Response("Bad sessionId", { status: 400 });
  if (body.state) await sync(auth.userId, body.sessionId, body.state);
  else await heartbeat(auth.userId, body.sessionId, body);
  return new Response(null, { status: 204 });
}

// Who the tab is signed in as, and the overrides this session held before a reload so the tab can put them back.
export async function GET(request: Request) {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;

  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (!isSafeId(sessionId)) return new Response("Bad sessionId", { status: 400 });
  return Response.json({ userId: auth.userId, mocks: await getMocks(auth.userId, sessionId) });
}
