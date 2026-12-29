import { join } from "node:path";
import { z } from "zod";
import { findProgram } from "../bridge/program.ts";
import { findMisfits, type Misfit } from "../connectors/codex/misfits.ts";
import { listModels, type Model } from "../connectors/codex/models.ts";
import { askCodex, printForReading } from "../connectors/codex/reads.ts";
import { applyFixes, factPlace, keyOf, stillThere } from "../core/fixes.ts";
import type { Contents, Fix } from "../core/types.ts";
import { readJson, writeJson } from "../machine/folder.ts";
import type { Job } from "./push.ts";
import { answerOf, type Answer, type Answers, type Decision } from "./review.ts";
import { around, fileName, oneLine } from "./words.ts";

const GROUP = "Doesn't fit Codex";
const MOST = 400;
const short = (text: string) => (text.length > MOST ? `${text.slice(0, MOST)}…` : text);

/** What a misfit becomes with this answer. Null: ask again next time. */
function fixFor(misfit: Misfit, { key, words }: Answer, today: string): Fix | null {
  const to = key === "t" ? (words ?? null) : key === "l" ? null : misfit.fixes[Number(key) - 1]?.to;
  if (key === "s" || to === undefined) return null;
  return { ai: "codex", place: misfit.place, line: misfit.line, to, updated: today };
}

function decisionFor(misfit: Misfit, answers: Answers, total: number, today: string, knowsModels: boolean, was?: Fix): Decision {
  const { place, line, why, canWrite } = misfit;
  // What the user chose before stays the suggestion, also when it was their own words.
  if (was?.to && !misfit.fixes.some((fix) => fix.to === was.to)) misfit.fixes = [{ label: `as before: "${was.to}"`, to: was.to }, ...misfit.fixes];
  const { fixes } = misfit;
  // Memory is a record. In other words it could say something that never was.
  const first = place.startsWith("fact:") ? "l" : fixes.length > 0 ? "1" : knowsModels ? "l" : "s";
  const known = was && (was.to === null ? "l" : fixes.findIndex((fix) => fix.to === was.to) + 1);
  const decision: Decision = {
    id: `fit ${keyOf(misfit)}`, group: GROUP, name: place.startsWith("fact:") ? "memory" : fileName(place), lines: [],
    question: "What should Codex get?",
    choices: [...fixes.map((fix, n) => ({ key: String(n + 1), label: fix.label.startsWith("\"") ? around(`"${line}`, fix.label, MOST)[1] : short(fix.label) })), ...(canWrite ? [{ key: "t", label: "my own words" }] : []), { key: "l", label: "leave it as it is" }, { key: "s", label: "ask me next time" }],
    suggested: known ? String(known) : first,
    all: { question: `${GROUP}: take the suggested answers (${total})?`, choices: [{ key: "a", label: "take them" }, { key: "c", label: "choose one by one" }, { key: "s", label: "ask me next time" }] },
  };
  const to = fixFor(misfit, answerOf(answers, decision), today)?.to;
  const [before, after] = around(line, to ?? line, MOST);
  return { ...decision, lines: [`- ${before}`, ...(to ? after.split("\n").map((part) => `+ ${part}`) : []), oneLine(why)] };
}

export interface Fitted {
  decisions: Decision[];
  /** With the new fixes, and without those whose line is gone. */
  contents: Contents;
  /** As Codex gets it. */
  given: Pick<Contents, "setup" | "facts">;
  /** Where the lines stand that Codex gets in other words because of this run. */
  changed: string[];
  /** How many lines were left for the next time. */
  open: number;
}

/** Looks for lines that don't fit, and for fixes. Remembers what Codex has, so that it's asked once. */
export function fitter(job: Job, again = false) {
  let models: Model[] | null | undefined;
  let hasClaude: boolean | undefined;
  const known = async () => (models === undefined ? (models = await listModels(job.home, job.env)) : models);

  /** `extra` holds what Codex itself found. Then the fixed rules had their turn already. */
  const fit = async (stored: Contents, answers: Answers, extra?: Misfit[]): Promise<Fitted> => {
    const kept = stillThere(stored);
    const old = new Map(kept.map((fix) => [keyOf(fix), fix]));
    hasClaude ??= (await findProgram("claude", job.env)) !== null;
    let found = extra ?? findMisfits(stored, null, hasClaude);
    if (!extra && found.length > 0) found = findMisfits(stored, await known(), hasClaude);
    const isAsked = (misfit: Misfit) => again || !old.has(keyOf(misfit));
    // With --again, a line Codex found earlier comes back too, though no rule knows it.
    const asked = [...found.filter(isAsked), ...(again && !extra ? kept.filter((fix) => !found.some((m) => keyOf(m) === keyOf(fix))).map((fix): Misfit => ({ place: fix.place, line: fix.line, why: "You decided about this line earlier.", fixes: fix.to === null ? [] : [{ label: `"${fix.to}"`, to: fix.to }], canWrite: true })) : [])];
    const decisions = asked.map((misfit) => decisionFor(misfit, answers, asked.length, job.now, extra !== undefined || Boolean(models), old.get(keyOf(misfit))));
    const fixes = new Map(old);
    const changed: string[] = [];
    let open = 0;
    asked.forEach((misfit, n) => {
      const fix = fixFor(misfit, answerOf(answers, decisions[n] as Decision), job.now);
      if (fix) fixes.set(keyOf(misfit), fix);
      else {
        fixes.delete(keyOf(misfit));
        open++;
      }
      if (fix?.to) changed.push(misfit.place);
    });
    const { fixes: _, ...rest } = stored;
    const contents: Contents = { ...rest, ...(fixes.size > 0 && { fixes: [...fixes.values()] }) };
    return { decisions, contents, given: applyFixes(contents, "codex"), changed, open };
  };

  const file = join(job.machine, "read-by-codex.json");
  return {
    fit,
    /** How many lines wait since Codex read exactly this text. Null: it hasn't read it. */
    openSince: async (given: Fitted["given"]): Promise<number | null> => {
      const last = await readJson(file, z.object({ print: z.string(), open: z.number().default(0) }));
      return last?.print === printForReading(given) ? last.open : null;
    },
    remember: (given: Fitted["given"], open: number) => writeJson(file, { print: printForReading(given), open }),
    /** Has Codex read it. Lines the user decided about already don't come back. */
    read: async (contents: Contents): Promise<Misfit[] | string> => {
      const got = await askCodex(job.home, job.env, applyFixes(contents, "codex"), await known());
      if (typeof got === "string") return got;
      const settled = new Set((contents.fixes ?? []).map(keyOf));
      const own = (misfit: Misfit) => (misfit.place.startsWith("fact:") ? contents.facts.find((f) => factPlace(f.id) === misfit.place)?.text : new TextDecoder().decode(contents.setup.get(misfit.place)?.bytes)) ?? "";
      return got.filter((misfit) => !settled.has(keyOf(misfit)) && own(misfit).split("\n").some((line) => line.trim() === misfit.line));
    },
  };
}
export type Fitter = ReturnType<typeof fitter>;
