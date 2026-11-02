"use client";

import { useEffect, useState } from "react";
import { useProxy } from "use-proxy";

export default function Home() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setCount((c) => c + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const { value, set, reset } = useProxy(count, { label: "count" });

  return (
    <main style={{ padding: "2rem" }}>
      <h1>useProxy</h1>
      <p>real: {count}</p>
      <p>proxied: {value}</p>
      <button onClick={() => set(999)}>override with 999</button>
      <button onClick={reset}>reset</button>
    </main>
  );
}
