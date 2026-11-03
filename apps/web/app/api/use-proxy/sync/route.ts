import { authenticate } from "@/server/auth";
import { getMocks, heartbeat, sync } from "@/server/sessions";

interface Body {
  sessionId: string;
  url?: string;
  title?: string;
  // Absent on a bare heartbeat.
  state?: { proxies: Record<string, unknown>; enabled: boolean; mocks: Record<string, unknown>; cleared: string[] };
}

// A tab reports in: it is alive, and (when something changed) what it currently holds.
export async function POST(request: Request) {
  const auth = authenticate(request);
  if (auth instanceof Response) return auth;

  const body = (await request.json()) as Body;
  await heartbeat(auth.userId, body.sessionId, body);
  if (body.state) await sync(auth.userId, body.sessionId, body.state);
  return new Response(null, { status: 204 });
}

// The overrides this session held before a reload, so the tab can put them back.
export async function GET(request: Request) {
  const auth = authenticate(request);
  if (auth instanceof Response) return auth;

  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (!sessionId) return new Response("Missing sessionId", { status: 400 });
  return Response.json(await getMocks(auth.userId, sessionId));
}
