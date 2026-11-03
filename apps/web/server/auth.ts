import { blocked } from "./guard";

/** Until WorkOS lands everyone is the same user. Every key and channel is already namespaced by this. */
const DEV_USER = "dev";

/** The user a request belongs to, or the response to reject it with. */
export function authenticate(request: Request): { userId: string } | Response {
  const denied = blocked(request);
  if (denied) return denied;
  return { userId: DEV_USER };
}
