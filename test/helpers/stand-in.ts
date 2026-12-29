import { chmod, mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { onTestFinished } from "vitest";
import { PATH } from "../helpers/press.ts";

const real = new URL("../../node_modules/.bin/codex", import.meta.url).pathname;

export interface Finding {
  line: string;
  why: string;
  fixes: string[];
}

/**
 * The real Codex, signed in to a stand-in for the model on this computer. `answer` gives what the model says to the nth
 * request: an object is its final answer, a string is a shell command it tries to run first.
 */
export async function signedIn(dir: string, answer: (request: string, n: number) => unknown): Promise<{ env: NodeJS.ProcessEnv; requests: string[] }> {
  const requests: string[] = [];
  const server = createServer((q, r) => {
    const parts: Buffer[] = [];
    q.on("data", (d: Buffer) => void parts.push(d));
    q.on("end", () => {
      const body = Buffer.concat(parts);
      const text = (q.headers["content-encoding"] === "zstd" ? zstdDecompressSync(body) : body).toString("utf8");
      if (!q.url?.includes("responses")) return void r.writeHead(404).end();
      const got = answer(text, requests.push(text) - 1);
      const item = typeof got === "string"
        ? { type: "function_call", call_id: `c${requests.length}`, name: "exec_command", arguments: JSON.stringify({ cmd: got }) }
        : { type: "message", role: "assistant", id: `m${requests.length}`, content: [{ type: "output_text", text: typeof got === "object" ? JSON.stringify(got) : String(got) }] };
      r.writeHead(200, { "content-type": "text/event-stream" });
      const usage = { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 };
      for (const event of [{ type: "response.created", response: { id: "r" } }, { type: "response.output_item.done", item }, { type: "response.completed", response: { id: "r", usage } }]) r.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      r.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => void server.close());
  const { port } = server.address() as { port: number };
  const provider = `model_providers.stand={name="stand",base_url="http://127.0.0.1:${port}/v1",env_key="STAND_KEY",wire_api="responses"}`;
  await mkdir(join(dir, "bin"), { recursive: true });
  await writeFile(join(dir, "bin/codex"), `#!/bin/sh\ncase "$1" in\n  login) exit 0 ;;\n  exec) shift; exec "${real}" exec -c 'model_provider="stand"' -c '${provider}' "$@" ;;\n  *) exec "${real}" "$@" ;;\nesac\n`);
  await chmod(join(dir, "bin/codex"), 0o755);
  return { env: { PATH: `${join(dir, "bin")}:${PATH}`, STAND_KEY: "x" }, requests };
}
