import { authenticate } from "@/server/auth";
import { isSafeId, storeResult } from "@/server/sessions";

// A tab's answer to a command from the MCP server.
export async function POST(request: Request) {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;

  const { commandId, result, error } = (await request.json()) as { commandId: string; result?: unknown; error?: string };
  if (!isSafeId(commandId)) return new Response("Bad commandId", { status: 400 });
  await storeResult(auth.userId, commandId, { result, error });
  return new Response(null, { status: 204 });
}
