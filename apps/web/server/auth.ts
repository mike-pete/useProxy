import { withAuth } from "@workos-inc/authkit-nextjs";
import { createRemoteJWKSet, jwtVerify } from "jose";

/** The AuthKit domain that issues MCP tokens, e.g. https://your-app.authkit.app. */
export function authkitDomain(): string {
  const domain = process.env.WORKOS_AUTHKIT_DOMAIN?.replace(/\/$/, "");
  if (!domain) throw new Error("Set WORKOS_AUTHKIT_DOMAIN to your AuthKit domain (WorkOS dashboard, Connect > Configuration).");
  return domain;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

async function userFromBearer(token: string, audience: string): Promise<string | undefined> {
  jwks ??= createRemoteJWKSet(new URL(`${authkitDomain()}/oauth2/jwks`));
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: authkitDomain(), audience });
    return payload.sub;
  } catch {
    return undefined;
  }
}

/**
 * The signed-in user a request belongs to, or the response to reject it with.
 * The MCP client sends an AuthKit OAuth token; the devtools tab is on this origin and carries the AuthKit session cookie.
 * Both resolve to the same user id, which every Redis key and channel is namespaced by.
 */
export async function authenticate(request: Request): Promise<{ userId: string } | Response> {
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  // A token must have been issued for this server (its resource URL), not just by the same AuthKit environment.
  const resource = new URL("/api/mcp", request.url).href;
  const userId = bearer ? await userFromBearer(bearer, resource) : (await withAuth()).user?.id;
  if (userId) return { userId };

  // Points an MCP client at where to sign in.
  const metadata = new URL("/.well-known/oauth-protected-resource", request.url).href;
  return new Response(JSON.stringify({ error: "Sign in required" }), {
    status: 401,
    headers: {
      "content-type": "application/json",
      "www-authenticate": `Bearer error="unauthorized", error_description="Authorization needed", resource_metadata="${metadata}"`,
    },
  });
}
