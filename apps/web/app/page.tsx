"use client";

import { useProxy } from "use-proxy";

export default function Home() {
  const count = useProxy();

  return (
    <main style={{ padding: "2rem" }}>
      <h1>useProxy</h1>
      <p>{count}</p>
    </main>
  );
}
