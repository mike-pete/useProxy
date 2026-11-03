import { authkitProxy } from "@workos-inc/authkit-nextjs";

// Keeps the AuthKit session cookie fresh so route handlers can read the user.
export default authkitProxy();

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
