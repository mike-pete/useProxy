import { Realtime } from "@upstash/realtime";
import { Redis } from "@upstash/redis";
import { enabledEventSchema, mocksEventSchema } from "@/shared/sync";

// The Vercel Marketplace integration names these KV_REST_API_*; Upstash's own console names them UPSTASH_REDIS_REST_*.
export const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL ?? "",
  token: process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN ?? "",
});

export const realtime = new Realtime({ redis, schema: { mocks: mocksEventSchema, enabled: enabledEventSchema } });
