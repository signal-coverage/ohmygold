import { readdirSync } from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as icons from "@/components/icons";

describe("icons", () => {
  it("exports one component per svg file", () => {
    const files = readdirSync(path.resolve(__dirname)).filter((f) => f.endsWith(".svg"));
    expect(Object.keys(icons)).toHaveLength(files.length);
  });

  it.each(Object.entries(icons))("%s is an svg that takes its size and colour from the caller", (_name, Icon) => {
    const { container } = render(<Icon className="size-5" aria-hidden="true" />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveClass("size-5");
    expect(svg).toHaveAttribute("viewBox", "0 0 24 24");
    expect(svg).not.toHaveAttribute("width");
    expect(svg.outerHTML).toContain("currentColor");
  });
});
