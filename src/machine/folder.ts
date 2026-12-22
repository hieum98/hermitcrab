import { z } from "zod";

export function machineFolder(_env: NodeJS.ProcessEnv, _platform: string, _home: string): string {
  return "";
}
export async function readJson<T>(_path: string, _schema: z.ZodType<T>): Promise<T | null> {
  return null;
}
export async function writeJson(_path: string, _value: unknown): Promise<void> {}
export async function withLock<T>(_folder: string, _fn: () => Promise<T>): Promise<T> {
  return undefined as T;
}
export const Settings = z.object({ store: z.object({ kind: z.literal("local"), folder: z.string() }) });
export const State = z.object({ agreed: z.unknown() });
