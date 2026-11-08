import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Running servers are recorded here so client commands can find them without a port. */
const DIR = join(tmpdir(), "use-proxy-servers");

export interface ServerRecord {
  port: number;
  pid: number;
}

export function register(record: ServerRecord): () => void {
  mkdirSync(DIR, { recursive: true });
  const file = join(DIR, `${record.port}.json`);
  writeFileSync(file, JSON.stringify(record));
  return () => rmSync(file, { force: true });
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The servers that are still running; records left by crashed ones are removed. */
export function running(): ServerRecord[] {
  let files: string[];
  try {
    files = readdirSync(DIR);
  } catch {
    return [];
  }
  const records: ServerRecord[] = [];
  for (const name of files) {
    const file = join(DIR, name);
    try {
      const record: ServerRecord = JSON.parse(readFileSync(file, "utf8"));
      if (alive(record.pid)) records.push(record);
      else rmSync(file, { force: true });
    } catch {
      rmSync(file, { force: true });
    }
  }
  return records.sort((a, b) => a.port - b.port);
}
