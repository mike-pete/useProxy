import { authkitDomain } from "@/server/auth";

// For MCP clients that look for the authorization server's metadata on the resource itself instead of following the one above.
export async function GET() {
  return Response.json(await (await fetch(`${authkitDomain()}/.well-known/oauth-authorization-server`)).json());
}
