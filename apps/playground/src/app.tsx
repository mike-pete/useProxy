import { useProxy } from "use-proxy";
import { z } from "zod";

const title = z.string();
const count = z.number().int().min(0);
const user = z.object({
  name: z.string(),
  email: z.email(),
  role: z.enum(["admin", "member", "guest"]),
  avatar: z.string().nullable(),
});
const todos = z.array(z.object({ id: z.number(), text: z.string(), done: z.boolean() }));

const realUser = { name: "Ada Lovelace", email: "ada@example.com", role: "admin" as const, avatar: null };
const realTodos = [
  { id: 1, text: "Write the analytical engine", done: true },
  { id: 2, text: "Publish the notes", done: false },
];

export function App() {
  const { value: heading } = useProxy({ id: "title", value: "Hello, useProxy", schema: title });
  const { value: visits } = useProxy({ id: "visits", value: 42, schema: count });
  const { value: account } = useProxy({ id: "user", value: realUser, schema: user });
  const { value: items } = useProxy({ id: "todos", value: realTodos, schema: todos });

  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 560, margin: "48px auto", padding: "0 16px" }}>
      <h1>{heading}</h1>
      <p>{visits} visits</p>
      <section>
        <h2>{account.name}</h2>
        <p>
          {account.email} · {account.role} · {account.avatar ?? "no avatar"}
        </p>
      </section>
      <ul>
        {items.map((todo) => (
          <li key={todo.id} style={{ textDecoration: todo.done ? "line-through" : undefined }}>
            {todo.text}
          </li>
        ))}
        {items.length === 0 && <li>Nothing to do.</li>}
      </ul>
    </main>
  );
}
