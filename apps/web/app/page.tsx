import Link from "next/link";
import type { ReactNode } from "react";
import { Prompts, Tagline, TryButton } from "./proxied";

const GITHUB = "https://github.com/mike-pete/useProxy";
const MCP_URL = "https://use-proxy.vercel.app/api/mcp";

const kw = "text-sky-300";
const str = "text-amber-200";
const dim = "text-neutral-500";

const STEPS = [
  { title: "Wrap a value", body: "Replace a piece of state or data with useProxy. It returns the real value until someone overrides it." },
  { title: "Connect your LLM", body: "Add the MCP server once. Every open tab with the devtools shows up as a session your LLM can see." },
  { title: "Just ask", body: "“Make the user an admin.” “Show the empty state.” The page updates live, no handlers, no reload." },
];

const FEATURES = [
  { title: "Live, not scripted", body: "Overrides land in the running page in under a second. Nothing to rebuild or restart." },
  { title: "Schema-checked", body: "Pass a zod schema and bad values are rejected with a clear reason, so an LLM can correct itself." },
  { title: "Any state, not just fetch", body: "Local state, flags, context, even props that came from the server. If it renders, you can mock it." },
  { title: "Survives reloads", body: "Overrides are saved per session and come back when the page does, until you reset them." },
  { title: "Every tab in sync", body: "Share the session link and a second tab follows along. Change it anywhere, see it everywhere." },
  { title: "One id per value", body: "Hooks are keyed by a plain string, so the LLM and the devtools editor point at the same thing." },
];

function Heading({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="max-w-2xl">
      <p className="text-sm font-medium text-lime-300">{eyebrow}</p>
      <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
      {children && <p className="mt-4 text-lg text-neutral-400">{children}</p>}
    </div>
  );
}

function CodeBlock({ children }: { children: ReactNode }) {
  return (
    <pre className="overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-900/60 p-4 font-mono text-[13px] leading-relaxed text-neutral-300">
      <code>{children}</code>
    </pre>
  );
}

export default function Home() {
  return (
    <main className="flex-1">
      <section className="relative overflow-hidden border-b border-neutral-900">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#ffffff08_1px,transparent_1px),linear-gradient(to_bottom,#ffffff08_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
        <div className="relative mx-auto max-w-6xl px-6 pt-20 pb-16 sm:pt-28">
          <div className="max-w-3xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-neutral-800 bg-neutral-900/60 px-3 py-1 text-xs text-neutral-400">
              <span className="size-1.5 rounded-full bg-lime-300" /> A React hook with an MCP server
            </p>
            <h1 className="mt-6 text-5xl font-semibold tracking-tight sm:text-7xl">
              Mock any state in a running page.
              <Tagline />
            </h1>
            <p className="mt-6 max-w-xl text-lg text-neutral-400">
              Backend not ready? Wrap a value in <code className="font-mono text-neutral-200">useProxy</code>, connect Claude, and ask for the
              state you need. The page changes while you watch.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/sign-in" className="rounded-md bg-lime-300 px-5 py-2.5 font-medium text-neutral-950 transition hover:bg-lime-200">
                Get started
              </Link>
              <TryButton />
              <a href={GITHUB} className="rounded-md border border-neutral-700 px-5 py-2.5 font-medium transition hover:bg-neutral-900">
                GitHub ↗
              </a>
            </div>
            <p className="mt-4 text-sm text-neutral-500">
              Or press <kbd className="rounded border border-neutral-700 px-1.5 py-0.5 font-mono text-xs text-neutral-300">Ctrl</kbd> +{" "}
              <kbd className="rounded border border-neutral-700 px-1.5 py-0.5 font-mono text-xs text-neutral-300">`</kbd> on any page.
            </p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-24">
        <Heading eyebrow="How it works" title="Three steps, one hook.">
          The library does no networking. The devtools in your dev build do the talking.
        </Heading>
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <div key={step.title} className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-6">
              <span className="font-mono text-sm text-neutral-600">0{i + 1}</span>
              <h3 className="mt-3 text-lg font-semibold">{step.title}</h3>
              <p className="mt-2 text-neutral-400">{step.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-6">
          <CodeBlock>
            <span className={kw}>const</span> {"{ value: revenue } = "}
            <span className="text-lime-300">useProxy</span>
            {"({\n  id: "}
            <span className={str}>&quot;revenue&quot;</span>
            {",\n  value: data.revenue,\n  schema: z."}
            <span className="text-lime-300">number</span>
            {"().nonnegative(),\n});  "}
            <span className={dim}>{"// real until someone says otherwise"}</span>
          </CodeBlock>
        </div>
      </section>

      <section className="border-y border-neutral-900 bg-neutral-900/20">
        <div className="mx-auto max-w-6xl px-6 py-24">
          <Heading eyebrow="Why it works" title="Built for working without a backend." />
          <div className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <div key={feature.title}>
                <h3 className="font-semibold">{feature.title}</h3>
                <p className="mt-2 text-neutral-400">{feature.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-24">
        <div className="grid gap-12 lg:grid-cols-2">
          <div className="min-w-0">
            <Heading eyebrow="Connect" title="One command to hook up Claude Code.">
              Sign in with the same account in the browser and in your MCP client. Your sessions stay yours.
            </Heading>
            <div className="mt-8">
              <CodeBlock>
                <span className={dim}>$ </span>claude mcp add --transport http use-proxy {MCP_URL}
              </CodeBlock>
            </div>
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-neutral-500">Then try</p>
            <Prompts />
          </div>
        </div>
      </section>

      <footer className="border-t border-neutral-900 px-6 py-8 text-center text-sm text-neutral-600">
        <a href={GITHUB} className="hover:text-neutral-300">
          mike-pete/useProxy
        </a>
      </footer>
    </main>
  );
}
