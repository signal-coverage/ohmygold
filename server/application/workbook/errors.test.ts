import { describe, expect, it } from "vitest";
import { ApplicationError } from "@/server/application/errors";
import { WorkbookError } from "@/server/application/workbook/errors";

describe("WorkbookError", () => {
  it("keeps every issue and says where each one is", () => {
    const issues = [
      { sheet: "Rates", row: 3, column: "Rate", message: "must be text" },
      { sheet: "Journal", row: 2, message: "is a duplicate" },
      { sheet: "Tags", message: "unknown sheet" },
    ];
    const error = new WorkbookError(issues);
    expect(error).toBeInstanceOf(ApplicationError);
    expect(error.code).toBe("WORKBOOK_INVALID");
    expect(error.issues).toEqual(issues);
    expect(error.message).toBe("Rates row 3, Rate: must be text; Journal row 2: is a duplicate; Tags: unknown sheet");
  });

  it("does not turn thousands of issues into a message of the same length", () => {
    const issues = Array.from({ length: 1000 }, (_, i) => ({ sheet: "Rates", row: i + 2, message: "bad" }));
    const error = new WorkbookError(issues);
    expect(error.issues).toHaveLength(1000);
    expect(error.message).toMatch(/and 995 more$/);
  });
});
