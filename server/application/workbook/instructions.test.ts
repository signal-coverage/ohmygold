import { describe, expect, it } from "vitest";
import { INSTRUCTIONS } from "@/server/application/workbook/instructions";

describe("the instructions in every workbook", () => {
  it.each([/period lock/, /balance assertions/, /rate settings/, /display currency/, /other members and their roles/, /audit history/, /tags/])("say that the file leaves out %s", (what) => {
    expect(INSTRUCTIONS.find((line) => line.startsWith("Not in this file:"))).toMatch(what);
  });

  it("tell the user to set the period lock again", () => {
    expect(INSTRUCTIONS.join("\n")).toMatch(/set the period lock again/i);
  });
});
