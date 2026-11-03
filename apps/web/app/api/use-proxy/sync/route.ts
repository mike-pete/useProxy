import { authenticate } from "@/server/auth";
import { getMocks, heartbeat, saveMocks } from "@/server/sessions";
import { safeId, syncSchema, type Bootstrap } from "@/shared/sync";

const MAX_BODY_CHARS = 1_000_000;

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export async function POST(request: Request) {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;

  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) return new Response("Too large", { status: 413 });
  const body = syncSchema.safeParse(parseJson(text));
  if (!body.success) return new Response("Bad request", { status: 400 });
  const { sessionId, origin, state, ...info } = body.data;
  if (state) {
    const { proxies, enabled, ...change } = state;
    await saveMocks(auth.userId, sessionId, origin, change, { enabled, proxies });
  } else await heartbeat(auth.userId, sessionId, info);
  return new Response(null, { status: 204 });
}

export async function GET(request: Request) {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;

  const sessionId = safeId.safeParse(new URL(request.url).searchParams.get("sessionId"));
  if (!sessionId.success) return new Response("Bad sessionId", { status: 400 });
  return Response.json({ userId: auth.userId, mocks: await getMocks(auth.userId, sessionId.data) } satisfies Bootstrap);
}
