import { IconCheck, IconCopy } from "@tabler/icons-react";
import { useState, type ReactNode } from "react";

export const REPO = "https://github.com/mike-pete/useProxy";
export const NPM = "https://www.npmjs.com/package/@mike.pete/useproxy";
// What `useproxy serve` listens on when it can.
export const DEFAULT_PORT = 8008;
export const PACKAGE = "@mike.pete/useproxy";

/** A button that copies `text` and says so for a moment. */
function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard can be blocked; the text is still selectable.
    }
  };
  return { copied, copy };
}

const CopyIcon = ({ copied }: { copied: boolean }) => (copied ? <IconCheck size={18} stroke={2.5} aria-label="Copied" /> : <IconCopy size={18} stroke={2.5} aria-label="Copy" />);

const copyLabel = "flex shrink-0 items-center border-l-2 border-paper bg-accent px-3 text-ink";

/** What a user hands to their LLM so it can drive the demo page. */
export const LLM_PROMPT = `You can change what a running web page shows by using useProxy, a React hook plus a CLI. Values the page wraps in useProxy can be overridden from the command line, and the page updates live.

Setup: start a server in the background with \`npx ${PACKAGE} serve\` (it listens on port ${DEFAULT_PORT}). The demo page is already open and connects to it by itself. If it isn't connected, ask me to reload it and click Allow if Chrome asks to reach the local network.

Commands (run each as \`npx ${PACKAGE} <command>\`):
- list: every proxied value on the page
- get <id>: one value with its real value, current override and schema (as zod code)
- set <id> '<json>': override a value; it is checked against the schema and errors tell you what to fix
- reset <id>: remove an override
- disable / enable: turn all overrides off or on
- pages: tabs connected to the server

The demo page has these ids: headline (a string), user and todos. Start with \`list\`, then \`get\` an id before you \`set\` it so your JSON matches its schema.\n\nYour first task: set \`user\` so its name is my name, the person you're talking to, its email is my email if you know it, and its role is \"admin\". Keep its other fields. If you don't know my name, make your best guess from what you know about me (git config, account email, prior conversation) and don't ask. Then set \`todos\` with the first two tasks checked off, keeping every task as it is otherwise. Reset everything when I say so.`;

export function CopyPrompt() {
  const { copied, copy } = useCopy(LLM_PROMPT);
  return (
    <div className="brut overflow-hidden bg-surface">
      <div className="flex items-stretch justify-between border-b-2 bg-raised border-paper font-mono text-sm">
        <span className="px-4 py-2 font-bold uppercase">Prompt for your LLM</span>
        <button type="button" onClick={copy} className={copyLabel}>
          <CopyIcon copied={copied} />
        </button>
      </div>
      <pre className="scrollbar-brut max-h-40 overflow-y-auto p-4 font-mono text-xs leading-5 whitespace-pre-wrap text-paper/70">{LLM_PROMPT}</pre>
    </div>
  );
}

export function Pill({ children }: { children: ReactNode }) {
  return <span className="inline-block rounded-md border-2 border-paper bg-third px-2 py-px font-mono text-[11px] font-bold text-ink uppercase">{children}</span>;
}
