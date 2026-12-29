// The real terminal.
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { Stopped, terminal } from "../../src/cli/terminal.ts";

describe("self-check, a real terminal", () => {
  const start = () => {
    const input = new PassThrough();
    const said: string[] = [];
    const output = { write: (text: string) => void said.push(text), isTTY: true };
    return { input, said, real: terminal(Object.assign(input, { isTTY: true }) as unknown as NodeJS.ReadStream, output as unknown as NodeJS.WriteStream) };
  };
  const soon = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

  it("test_r16_a_paste_of_several_lines_comes_in_whole", async () => {
    const { input, real } = start();
    const got = real.write("Paste it.");
    await soon();
    input.write("one\ntwo\n\nthree\n");
    await soon(400);
    input.write("\n");
    expect(await got).toBe("one\ntwo\n\nthree");
  });

  it("test_r16_an_end_line_ends_it_and_the_rest_answers_nothing", async () => {
    const { input, real } = start();
    const got = real.write("Paste it.", "THE END");
    await soon();
    input.write("one\n\ntwo\nTHE END\ny\n");
    expect(await got).toBe("one\n\ntwo");
    const asked = real.ask("Sure?", [{ key: "y", label: "yes" }, { key: "n", label: "no" }]);
    await soon();
    input.write("\n");
    expect(await asked).toBe("n");
  });

  it("test_r16_the_end_of_the_input_stops", async () => {
    const { input, real } = start();
    const got = real.write("Paste it.");
    await soon();
    input.end();
    await expect(got).rejects.toBeInstanceOf(Stopped);
  });
});
