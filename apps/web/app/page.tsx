"use client";

import { useEffect, useState } from "react";
import { useProxy } from "use-proxy";
import { z } from "zod";

const countSchema = z.number().max(1000);

export default function Home() {
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState("");

  useEffect(() => {
    const id = setInterval(() => setCount((c) => c + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const { value, setValue, reset } = useProxy(count, { label: "count", schema: countSchema });

  return (
    <main style={{ padding: "2rem" }}>
      <h1>useProxy</h1>
      <p>real: {count}</p>
      <p>proxied: {value}</p>
      <p>last set: {status || "-"}</p>
      <button onClick={() => setStatus(setValue(999) ? "999 accepted" : "999 rejected")}>
        override with 999
      </button>
      <button onClick={() => setStatus(setValue(5000) ? "5000 accepted" : "5000 rejected")}>
        override with 5000
      </button>
      <button onClick={reset}>reset</button>
    </main>
  );
}
