import { withAuth } from "@workos-inc/authkit-nextjs";
import Link from "next/link";
import { connection } from "next/server";
import { NavUser } from "./nav-user";

export async function Navbar() {
  // withAuth checks the token's expiry against the clock, which can't be prerendered.
  await connection();
  const { user } = await withAuth();
  const name = user && ([user.firstName, user.lastName].filter(Boolean).join(" ") || user.email);

  return (
    <nav className="flex items-center justify-between border-b border-neutral-800 px-8 py-3">
      <Link href="/" className="font-semibold">
        useProxy
      </Link>
      <NavUser user={name ? { name } : null} />
    </nav>
  );
}
