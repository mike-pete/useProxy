import { Realtime } from "@upstash/realtime";
import { Redis } from "@upstash/redis";
import { z } from "zod";

// The Vercel Marketplace integration names these KV_REST_API_*; Upstash's own console names them UPSTASH_REDIS_REST_*.
export const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL ?? "",
  token: process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN ?? "",
});

// A request from the MCP server to a tab; the tab answers by POSTing to /api/use-proxy/result.
export const commandSchema = z.object({ commandId: z.string(), issuedAt: z.number(), method: z.string(), params: z.record(z.string(), z.unknown()) });
export type Command = z.infer<typeof commandSchema>;

export const realtime = new Realtime({ redis, schema: { command: commandSchema } });
