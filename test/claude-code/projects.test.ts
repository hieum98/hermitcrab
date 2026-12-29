// Projects whose name can't be shown.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { placesByName, readProjects } from "../../src/connectors/claude-code/projects.ts";
import { fill, home } from "../helpers/homes.ts";
import { account } from "../helpers/projects.ts";

describe("real-setup, R5: names that can't be shown", () => {
  it("test_r5_a_folder_whose_name_can_t_be_shown_still_counts_as_a_look_alike", async () => {
    const dir = await home({ "my-app/x": "", "my\u0007app/x": "", "web/x": "" });
    await fill(dir, { ".claude.json": account(["my-app", "my\u0007app", "web"].map((name) => join(dir, name))) });
    const places = placesByName(await readProjects(dir));
    expect(places.get("my-app")).toEqual({ folders: ["~/my-app"] });
    expect(places.get("web")).toEqual({ heading: "~/web", folders: ["~/web"] });
  });
});
