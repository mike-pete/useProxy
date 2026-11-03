import { authenticate } from "@/server/auth";
import { storeResult } from "@/server/sessions";

// A tab's answer to a command from the MCP server.
export async function POST(request: Request) {
  const auth = authenticate(request);
  if (auth instanceof Response) return auth;

  const { commandId, result, error } = (await request.json()) as { commandId: string; result?: unknown; error?: string };
  await storeResult(auth.userId, commandId, { result, error });
  return new Response(null, { status: 204 });
}
