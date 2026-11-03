const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

/** These routes can rewrite what a running app sees, so only local callers get through. */
export function blocked(request: Request): Response | undefined {
  // Dev tooling only: in a production build the routes don't exist.
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });

  const host = request.headers.get("host")?.replace(/:\d+$/, "");
  if (!host || !LOCAL.test(host)) return new Response("Forbidden", { status: 403 }); // DNS rebinding

  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (!LOCAL.test(new URL(origin).hostname)) return new Response("Forbidden", { status: 403 });
    } catch {
      return new Response("Forbidden", { status: 403 });
    }
  }
}
