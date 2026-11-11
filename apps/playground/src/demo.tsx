import { useRef, useState, type FormEvent } from "react";
import { useProxy } from "@mike.pete/useproxy";
import { z } from "zod";
import { BrowserFrame, StateEditor } from "./frame";
import { CopyPrompt } from "./ui";

const user = z.object({
  name: z.string(),
  email: z.email(),
  role: z.enum(["admin", "user", "guest"]),
  avatar: z.string().nullable(),
});
const todos = z.array(z.object({ id: z.number(), text: z.string(), done: z.boolean() }));

const realUser = { name: "John Doe", email: "john@example.com", role: "user" as const, avatar: null };
const realTodos = [
  { id: 1, text: "Run the test prompt above", done: false },
  { id: 2, text: "Mock new data for this page", done: false },
  { id: 3, text: "Star this project on GitHub", done: false },
  { id: 4, text: "Install useProxy in your app", done: false },
  { id: 5, text: "Give your AI state superpowers", done: false },
];

/** The real thing: two proxied values, the same hook your app would use. */
function LiveCard() {
  const { value: account } = useProxy({ id: "user", value: realUser, schema: user });
  // The real list is ordinary state. useProxy returns it until something overrides it.
  const [list, setList] = useState(realTodos);
  const [draft, setDraft] = useState("");
  const nextId = useRef(realTodos.length + 1);
  const { value: items } = useProxy({ id: "todos", value: list, schema: todos });

  const toggle = (id: number) => setList((current) => current.map((todo) => (todo.id === id ? { ...todo, done: !todo.done } : todo)));
  const remove = (id: number) => setList((current) => current.filter((todo) => todo.id !== id));
  const add = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setList((current) => [...current, { id: nextId.current++, text, done: false }]);
    setDraft("");
  };

  return (
    <div className="space-y-4 p-4 sm:p-5">
      <div className="flex items-center gap-4 rounded-md border-2 border-paper bg-raised p-3">
        <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md border-2 border-paper bg-accent text-xl font-bold text-ink">
          {account.avatar ? <img src={account.avatar} alt="" className="size-full object-cover" /> : account.name.charAt(0)}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-bold">{account.name}</h3>
          <p className="truncate font-mono text-sm text-paper/70">{account.email}</p>
        </div>
        <span className="shrink-0 rounded-md border-2 border-paper bg-second px-1.5 font-mono text-xs font-bold text-ink uppercase">{account.role}</span>
      </div>

      <div className="overflow-hidden rounded-md border-2 border-paper bg-raised">
        <div className="flex items-center justify-between border-b-2 border-paper bg-second px-4 py-2 text-ink">
          <span className="font-bold">Todos</span>
          <span className="font-mono text-xs tabular-nums">{items.filter((todo) => !todo.done).length} left</span>
        </div>
        <ul className="divide-y-2 divide-paper/20">
          {items.map((todo) => (
            <li key={todo.id} className="group flex items-center gap-3 px-4 py-2.5">
              <button
                type="button"
                role="checkbox"
                aria-checked={todo.done}
                aria-label={`Mark "${todo.text}" ${todo.done ? "not done" : "done"}`}
                onClick={() => toggle(todo.id)}
                className={`flex size-5 shrink-0 items-center justify-center rounded border-2 border-paper text-xs font-bold ${todo.done ? "bg-accent text-ink" : ""}`}
              >
                {todo.done && "✓"}
              </button>
              <span className={`min-w-0 flex-1 truncate ${todo.done ? "text-paper/40 line-through" : ""}`}>{todo.text}</span>
              <button
                type="button"
                aria-label={`Delete "${todo.text}"`}
                onClick={() => remove(todo.id)}
                className="px-1.5 font-bold opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 hover:text-third focus-visible:opacity-100"
              >
                ×
              </button>
            </li>
          ))}
          {items.length === 0 && <li className="px-4 py-6 text-center font-mono text-sm text-paper/50">Nothing to do.</li>}
        </ul>
        <form onSubmit={add} className="flex border-t-2 border-paper">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Add a todo"
            aria-label="New todo"
            className="min-w-0 flex-1 bg-ink/40 px-4 py-2 text-sm outline-none placeholder:text-paper/40 focus:bg-paper/10"
          />
          <button type="submit" disabled={!draft.trim()} className="border-l-2 border-paper px-4 font-bold uppercase enabled:hover:bg-accent enabled:hover:text-ink disabled:text-paper/30">
            Add
          </button>
        </form>
      </div>
    </div>
  );
}

export function Demo() {
  return (
    <section className="mx-auto w-full max-w-5xl px-6 pt-16 pb-24">
      <div className="space-y-3">
        <h2 className="flex flex-wrap items-center gap-x-3 gap-y-2 text-lg font-bold">
          <span className="rounded-md bg-accent px-2 py-0.5 font-mono text-sm text-ink uppercase">This page uses it</span>
          <span>Try it out with the prompt below:</span>
        </h2>
        <CopyPrompt />
      </div>
      <div className="mt-16 grid gap-6 lg:h-[440px] lg:grid-cols-2">
        <div className="h-[360px] min-w-0 lg:h-full">
          <StateEditor />
        </div>
        <div className="h-[440px] min-w-0 lg:h-full">
          <BrowserFrame>
            <LiveCard />
          </BrowserFrame>
        </div>
      </div>
    </section>
  );
}
