import { authkitDomain } from "@/server/auth";

// Tells an MCP client who issues tokens for /api/mcp, so it can send the user to sign in.
export async function GET(request: Request) {
  return Response.json({
    resource: new URL("/api/mcp", request.url).href,
    authorization_servers: [authkitDomain()],
    bearer_methods_supported: ["header"],
  });
}
