import { useProxy } from "@mike.pete/useproxy";
import { z } from "zod";
import { NPM, REPO } from "./ui";

const headlineSchema = z.string().max(120);

export function Hero() {
  // The headline is proxied too: an LLM can rewrite the page that advertises it.
  const { value: headline } = useProxy({ id: "headline", value: "Let your LLM mock your UI.", schema: headlineSchema });

  return (
    <header className="mx-auto max-w-5xl px-6">
      <nav className="flex items-center justify-between py-6 font-mono text-sm">
        <span className="rounded-md border-2 border-paper bg-accent px-2.5 py-0.5 font-bold text-ink">useProxy</span>
        <div className="flex gap-5 font-bold uppercase">
          <a href={NPM} className="underline decoration-2 underline-offset-4 hover:text-accent">npm</a>
          <a href={REPO} className="underline decoration-2 underline-offset-4 hover:text-accent">GitHub</a>
        </div>
      </nav>
      <h1 className="mt-12 max-w-3xl text-5xl leading-[1.02] font-bold tracking-tight text-balance sm:text-7xl">{headline}</h1>
      <p className="mt-6 max-w-xl text-xl text-paper/80 text-pretty">
        Wrap a value in <code className="rounded bg-paper px-1.5 font-mono text-[0.85em] text-ink">useProxy</code> and an LLM can change it in the running page, from the command line.
      </p>
    </header>
  );
}
