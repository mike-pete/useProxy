"use client";

import { useProxy } from "use-proxy";
import { z } from "zod";
import { setDevtoolsOpen } from "./devtools-open";

const TAGLINE = "Let your LLM do it.";
const PROMPTS = ["List the values on my open page.", "Set the user to someone with no avatar.", "Make the cart contain 40 items.", "Put everything back."];

/** The hero's second line, proxied so the devtools can rewrite it. */
export function Tagline() {
  const { value } = useProxy({ id: "tagline", value: TAGLINE, schema: z.string() });
  return <span className="block text-neutral-500">{value}</span>;
}

/** The example prompts, proxied: swap in an empty list to see the empty state. */
export function Prompts() {
  const { value } = useProxy({ id: "prompts", value: PROMPTS, schema: z.array(z.string()) });
  return (
    <ul className="mt-4 space-y-3 text-lg">
      {value.map((prompt, i) => (
        <li key={i} className="rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-3 text-neutral-300">
          {prompt}
        </li>
      ))}
    </ul>
  );
}

export function TryButton() {
  return (
    <button
      onClick={() => setDevtoolsOpen(true)}
      className="cursor-pointer rounded-md border border-lime-300/50 px-5 py-2.5 font-medium text-lime-300 transition hover:bg-lime-300/10"
    >
      Try it on this page
    </button>
  );
}
