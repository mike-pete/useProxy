import { handle } from "@upstash/realtime";
import { authenticate } from "@/server/auth";
import { realtime } from "@/server/realtime";

// The tab subscribes here. The channel names come from the browser, so each one is checked against the verified user.
export const GET = handle({
  realtime,
  middleware: async ({ request, channels }) => {
    const auth = await authenticate(request);
    if (auth instanceof Response) return auth;
    if (channels.some((channel) => !channel.startsWith(`u:${auth.userId}:s:`))) return new Response("Forbidden", { status: 403 });
  },
});
