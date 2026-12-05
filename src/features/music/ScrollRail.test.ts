import { describe, expect, it } from "vitest";
import { railEdges, railTileStep } from "./ScrollRail";

describe("Home rail navigation", () => {
  it("only offers directions with more content, including after resizing", () => {
    const rail = { scrollWidth: 800, clientWidth: 300, scrollLeft: 0 };
    expect(railEdges(rail)).toEqual({ left: false, right: true });
    expect(railEdges({ ...rail, scrollLeft: 250 })).toEqual({ left: true, right: true });
    expect(railEdges({ ...rail, scrollLeft: 500 })).toEqual({ left: true, right: false });
    expect(railEdges({ ...rail, clientWidth: 800 })).toEqual({ left: false, right: false });
  });

  it("moves by one tile including its gap, or by the width of a single tile", () => {
    const first = { offsetLeft: 20, offsetWidth: 210 };
    expect(railTileStep(first, { offsetLeft: 242 })).toBe(222);
    expect(railTileStep(first, null)).toBe(210);
  });
});
