/** One possible answer to a question. */
export interface Choice {
  key: string;
  label: string;
}

/** Where Hermitcrab talks to the user. */
export interface Terminal {
  /** False when nobody is there to answer, for example in a script. */
  interactive: boolean;
  say(text: string): void;
  /** Returns the key of the choice the user made. The first choice is the safe one, for when they only press Enter. */
  ask(question: string, choices: Choice[]): Promise<string>;
}

/** Everything a run takes from outside, so that a test can make it up. */
export interface World {
  home: string;
  env: NodeJS.ProcessEnv;
  platform: string;
  now: Date;
  terminal: Terminal;
}

/** Runs one command. Returns the exit code: 0 done, 1 error, 2 needs the user, 3 stopped by a privacy check. */
export async function run(_args: string[], _world: World): Promise<number> {
  return -1;
}
