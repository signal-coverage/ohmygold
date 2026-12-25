import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT } from "./consts";
import type { Layout } from "./types";
import { moveSection, parseLayout, storageKey } from "./utils";

describe("parseLayout", () => {
  it("is the default when nothing was stored", () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
  });

  it.each(["", "{", "null", "[]", '{"a":1}', '[["nope"]]', "[1,2,3]"])("is the default for %j, which is not an arrangement", (stored) => {
    expect(parseLayout(stored)).toEqual(DEFAULT_LAYOUT);
  });

  it("keeps a stored arrangement, empty columns included", () => {
    const stored: Layout = [[], ["quickEntry", "available", "spending"], ["movements", "flows"]];
    expect(parseLayout(JSON.stringify(stored))).toEqual(stored);
  });

  it("drops what it does not know and what is repeated, and adds what is missing", () => {
    const layout = parseLayout('[["movements","movements","nope"],[],["quickEntry"]]');
    expect(layout.flat().sort()).toEqual(DEFAULT_LAYOUT.flat().sort());
    expect(layout).toEqual([["movements", "available", "spending", "flows"], [], ["quickEntry"]]);
  });
});

describe("moveSection", () => {
  it("moves up within a column to where the other one is", () => {
    expect(moveSection(DEFAULT_LAYOUT, "flows", "available")).toEqual([["flows", "available", "spending"], ["movements"], ["quickEntry"]]);
  });

  it("moves down within a column to where the other one is", () => {
    expect(moveSection(DEFAULT_LAYOUT, "available", "flows")).toEqual([["spending", "flows", "available"], ["movements"], ["quickEntry"]]);
  });

  it("goes before the section it is dropped on in another column", () => {
    expect(moveSection(DEFAULT_LAYOUT, "quickEntry", "movements")).toEqual([["available", "spending", "flows"], ["quickEntry", "movements"], []]);
  });

  it("goes into an empty column", () => {
    expect(moveSection([["available"], [], ["quickEntry"]], "available", "column-1")).toEqual([[], ["available"], ["quickEntry"]]);
  });

  it("goes to the end of a column it is dropped on", () => {
    expect(moveSection(DEFAULT_LAYOUT, "available", "column-1")).toEqual([["spending", "flows"], ["movements", "available"], ["quickEntry"]]);
  });

  it("stays where it is when dropped on itself, and never changes the layout it was given", () => {
    expect(moveSection(DEFAULT_LAYOUT, "flows", "flows")).toEqual(DEFAULT_LAYOUT);
    moveSection(DEFAULT_LAYOUT, "flows", "column-2");
    expect(DEFAULT_LAYOUT).toEqual([["available", "spending", "flows"], ["movements"], ["quickEntry"]]);
  });
});

describe("storageKey", () => {
  it("is one per user", () => {
    expect(storageKey("user_1")).toBe("ohmygold.home-layout.v1:user_1");
  });
});
