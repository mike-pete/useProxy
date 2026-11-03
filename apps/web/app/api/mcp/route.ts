import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticate } from "@/server/auth";
import { createMcpServer } from "@/server/tools";

// The MCP endpoint: point an MCP client at http://localhost:3000/api/mcp (Streamable HTTP).
export async function POST(request: Request) {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;

  // Stateless, one server per request: there's no session to resume, and the state lives in Redis.
  const mcp = createMcpServer(auth.userId);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await mcp.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    void mcp.close();
  }
}

const notAllowed = () => new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });

export const GET = notAllowed;
export const DELETE = notAllowed;
