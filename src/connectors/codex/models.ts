import { findProgram, runProgram } from "../../bridge/program.ts";
import { withTempHome } from "../../bridge/temp-home.ts";

export interface Model {
  name: string;
  about: string;
}

/** The models Codex lets the user pick, its best first. Null when it isn't installed or doesn't say. */
export async function listModels(home: string, env: NodeJS.ProcessEnv): Promise<Model[] | null> {
  const program = await findProgram("codex", env);
  if (!program) return null;
  const text = await withTempHome((empty) => runProgram(program, ["debug", "models"], { cwd: empty, env: { ...env, HOME: home }, seconds: 30 }));
  try {
    const { models } = JSON.parse(text ?? "") as { models: Record<string, unknown>[] };
    const listed = models.filter((m) => m.visibility === "list" && typeof m.slug === "string" && /^[\w.-]+$/.test(m.slug)).map((m) => ({ name: String(m.slug), about: String(m.description ?? "") }));
    return listed.length > 0 ? listed : null;
  } catch {
    return null;
  }
}

/** Codex's best model, its everyday one and its cheapest one, as far as its list tells. */
export function pickModels(models: Model[]): { best?: string; everyday?: string; cheap?: string } {
  const newest = (name: RegExp, about: RegExp) => (models.find((m) => name.test(m.name)) ?? models.find((m) => about.test(m.about)))?.name;
  const [first] = models;
  const everyday = newest(/-sol\b/, /everyday/i);
  const cheap = newest(/-luna\b/, /affordable|simpler tasks/i);
  return { ...(first && { best: first.name }), ...(everyday && { everyday }), ...(cheap && { cheap }) };
}
