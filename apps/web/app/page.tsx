"use client";

import { useEffect, useState } from "react";
import { useProxy } from "use-proxy";
import { z } from "zod";

const countSchema = z.number().max(1000);

const profileSchema = z.object({
  name: z.string().min(1),
  age: z.number().int().min(0),
  tags: z.array(z.string()),
});
const initialProfile = { name: "Ada", age: 36, tags: ["math"] };

function Temp() {
  const { value } = useProxy({ mounted: true, nested: { list: [1, 2, 3] } }, { label: "temp" });
  return <p>temp mounted ({value.mounted ? "yes" : "no"})</p>;
}

export default function Home() {
  const [count, setCount] = useState(0);
  const [statusState, setStatus] = useState("");
  const [showTempState, setShowTemp] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setCount((c) => c + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const { value, setValue, reset } = useProxy(count, { label: "count", schema: countSchema });
  const greeting = useProxy("hello", { label: "greeting", reactive: false });
  const { value: status } = useProxy(statusState, { label: "status" });
  const { value: showTemp } = useProxy(showTempState, { label: "showTemp" });
  const { value: profile } = useProxy(initialProfile, { label: "profile", schema: profileSchema });

  return (
    <main style={{ padding: "2rem" }}>
      <h1>useProxy</h1>
      <p>real: {count}</p>
      <p>proxied: {value}</p>
      <p>last set: {status || "-"}</p>
      <p>profile: {JSON.stringify(profile)}</p>
      <button onClick={() => setStatus(setValue(999) ? "999 accepted" : "999 rejected")}>
        override with 999
      </button>
      <button onClick={() => setStatus(setValue(5000) ? "5000 accepted" : "5000 rejected")}>
        override with 5000
      </button>
      <button onClick={reset}>reset</button>
      <hr />
      <button onClick={() => greeting.setValue("changed")}>set greeting (ref, no re-render)</button>
      <button onClick={greeting.reset}>reset greeting</button>
      <hr />
      <button onClick={() => setShowTemp((s) => !s)}>{showTemp ? "unmount" : "mount"} temp</button>
      {showTemp && <Temp />}
    </main>
  );
}
