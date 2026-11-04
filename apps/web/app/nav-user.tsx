"use client";

import Link from "next/link";
import { useProxy } from "use-proxy";
import { z } from "zod";

const userSchema = z.object({ name: z.string() }).nullable();

/** The signed-in user (null when signed out), proxied so the navbar can be mocked either way. */
export function NavUser({ user }: { user: { name: string } | null }) {
  const { value } = useProxy({ id: "user", value: user, schema: userSchema });

  return value ? (
    <span className="text-neutral-400">{value.name}</span>
  ) : (
    <Link href="/sign-in" className="text-neutral-400 hover:text-neutral-200">
      Sign in
    </Link>
  );
}
