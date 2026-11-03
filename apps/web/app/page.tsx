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

const section = "h-[50vh] border-b border-neutral-800 p-8";
const btn = "mr-2 mb-2 rounded border border-neutral-600 px-2 py-1 hover:bg-neutral-800";

function Temp() {
  const { value } = useProxy({ id: "temp", value: { mounted: true, nested: { list: [1, 2, 3] } } });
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

  const { value, setValue, reset } = useProxy({ id: "count", value: count, schema: countSchema });
  const greeting = useProxy({ id: "greeting", value: "hello", reactive: false });
  const { value: status } = useProxy({ id: "status", value: statusState });
  const { value: showTemp } = useProxy({ id: "showTemp", value: showTempState });
  const { value: profile } = useProxy({ id: "profile", value: initialProfile, schema: profileSchema });

  return (
    <main>
      <section className={section}>
        <h1 className="mb-4 text-2xl font-semibold">useProxy</h1>
        <p>real: {count}</p>
        <p>proxied: {value}</p>
        <p>last set: {status || "-"}</p>
        <div className="mt-2">
          <button className={btn} onClick={() => setStatus(setValue(999) ? "999 accepted" : "999 rejected")}>
            override with 999
          </button>
          <button className={btn} onClick={() => setStatus(setValue(5000) ? "5000 accepted" : "5000 rejected")}>
            override with 5000
          </button>
          <button className={btn} onClick={reset}>reset</button>
        </div>
      </section>
      <section className={section}>
        <h2 className="mb-4 text-xl font-semibold">profile</h2>
        <p>{JSON.stringify(profile)}</p>
      </section>
      <section className={section}>
        <h2 className="mb-4 text-xl font-semibold">greeting</h2>
        <button className={btn} onClick={() => greeting.setValue("changed")}>set greeting (ref, no re-render)</button>
        <button className={btn} onClick={greeting.reset}>reset greeting</button>
      </section>
      <section className={section}>
        <h2 className="mb-4 text-xl font-semibold">temp</h2>
        <button className={btn} onClick={() => setShowTemp((s) => !s)}>{showTemp ? "unmount" : "mount"} temp</button>
        {showTemp && <Temp />}
      </section>
    </main>
  );
}
