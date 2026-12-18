import type { Bot } from "@garage/protocol";
import { describe, expect, it } from "vite-plus/test";

import {
  arrangeBots,
  deleteDepartment,
  EMPTY_LAYOUT,
  moveBot,
  moveDepartment,
} from "./departmentsModel";

const bot = (id: string, updatedAt: string | null = null): Bot =>
  ({ id, name: id, updatedAt, unreadCount: 0 }) as unknown as Bot;

const ids = (sections: ReturnType<typeof arrangeBots>) =>
  sections.map((s) => [s.id, s.bots.map((b) => b.id)]);

describe("arrangeBots", () => {
  it("puts bots the layout doesn't name last, most recent first", () => {
    const bots = [bot("ted", "2026-01-01"), bot("hal", "2026-03-01"), bot("coach", "2026-02-01")];
    const layout = {
      departments: [{ id: "d1", name: "Home", bots: ["ted", "gone"] }],
      ungrouped: [],
    };
    expect(ids(arrangeBots(bots, layout))).toEqual([
      ["d1", ["ted"]],
      [null, ["hal", "coach"]],
    ]);
  });

  it("places a bot named twice only in its first place", () => {
    const layout = {
      departments: [
        { id: "d1", name: "A", bots: ["hal"] },
        { id: "d2", name: "B", bots: ["hal"] },
      ],
      ungrouped: ["hal"],
    };
    expect(ids(arrangeBots([bot("hal")], layout))).toEqual([
      ["d1", ["hal"]],
      ["d2", []],
      [null, []],
    ]);
  });
});

describe("moving", () => {
  const sections = arrangeBots([bot("a"), bot("b"), bot("c")], {
    departments: [{ id: "d1", name: "Lab", bots: ["a", "b"] }],
    ungrouped: ["c"],
  });

  it("moves a bot before another in another department", () => {
    expect(moveBot(sections, "c", "d1", "b")).toEqual({
      departments: [{ id: "d1", name: "Lab", bots: ["a", "c", "b"] }],
      ungrouped: [],
    });
  });

  it("moves a bot out of its department to the end of the ungrouped", () => {
    expect(moveBot(sections, "a", null)).toEqual({
      departments: [{ id: "d1", name: "Lab", bots: ["b"] }],
      ungrouped: ["c", "a"],
    });
  });

  it("saves bots the layout didn't name where they show", () => {
    const unnamed = arrangeBots([bot("a"), bot("z")], EMPTY_LAYOUT);
    expect(moveBot(unnamed, "z", null, "a").ungrouped).toEqual(["z", "a"]);
  });

  it("reorders departments and deletes one into the ungrouped", () => {
    const layout = {
      departments: [
        { id: "d1", name: "A", bots: ["a"] },
        { id: "d2", name: "B", bots: [] },
      ],
      ungrouped: ["c"],
    };
    expect(moveDepartment(layout, "d2", "d1").departments.map((d) => d.id)).toEqual(["d2", "d1"]);
    expect(deleteDepartment(layout, "d1")).toEqual({
      departments: [{ id: "d2", name: "B", bots: [] }],
      ungrouped: ["c", "a"],
    });
  });
});
