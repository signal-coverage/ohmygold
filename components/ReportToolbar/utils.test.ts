import { describe, expect, it } from "vitest";
import type { ReportConfig, ReportContext } from "./types";
import { apiDates, readOptions, toQuery } from "./utils";

const CONTEXT: ReportContext = { today: "2026-12-23", currencies: [{ code: "ARS" }, { code: "USD" }], displayCurrency: "ARS" };
const RANGE: ReportConfig = { period: "range", hasCurrency: true };
const read = (query: string, config = RANGE) => readOptions(new URLSearchParams(query), config, CONTEXT);

describe("readOptions", () => {
  it("starts with this year up to today, in the reader's currency", () => {
    expect(read("")).toEqual({ from: "2026-01-01", to: "2026-12-23", currency: "ARS" });
  });

  it("takes everything from the link", () => {
    expect(read("from=2025-02-01&to=2025-03-31&currency=USD&recorded=2025-06-30")).toEqual({ from: "2025-02-01", to: "2025-03-31", currency: "USD", recorded: "2025-06-30" });
  });

  it("starts in the year of the end when only that is given", () => {
    expect(read("to=2024-05-31")).toMatchObject({ from: "2024-01-01", to: "2024-05-31" });
    expect(read("to=2027-02-28")).toMatchObject({ from: "2026-01-01", to: "2027-02-28" });
  });

  it.each(["from=2026-02-30", "from=0002-01-01", "from=nope", "from=2027-01-01", "from=2026-12-01&to=2026-11-01", "currency=XXX", "recorded=2027-01-01", "recorded=2025-12-31", "recorded=2026-12-23"])(
    "leaves out what makes no sense: %s",
    (query) => {
      const options = read(query);
      expect(options.from).toBe("2026-01-01");
      expect(options.currency).toBe("ARS");
      expect(options.recorded).toBeUndefined();
    },
  );

  it("has an optional start, one day, or an account, as the report asks", () => {
    expect(read("", { period: "openRange", accounts: [{ value: "a", label: "A" }] })).toEqual({ to: "2026-12-23" });
    expect(read("account=a", { period: "openRange", accounts: [{ value: "a", label: "A" }] })).toMatchObject({ account: "a" });
    expect(read("account=b", { period: "openRange", accounts: [{ value: "a", label: "A" }] }).account).toBeUndefined();
    expect(read("", { period: "day" })).toEqual({});
    expect(read("from=2026-01-01&to=2026-11-30", { period: "day" })).toEqual({ to: "2026-11-30" });
    expect(read("to=2026-12-24", { period: "day" })).toEqual({});
  });
});

describe("toQuery", () => {
  it("writes every option, so the link means the same to another reader and on another day", () => {
    const query = toQuery({ from: "2026-01-01", to: "2026-12-23", currency: "USD", recorded: "2026-12-01", account: "a" });
    expect(query).toBe("from=2026-01-01&to=2026-12-23&currency=USD&recorded=2026-12-01&account=a");
    expect(toQuery({})).toBe("");
  });
});

describe("apiDates", () => {
  it("asks for the end of the day of the books, and of the recording day on this computer", () => {
    expect(apiDates({ to: "2026-11-30", recorded: "2026-12-01" }, CONTEXT)).toEqual({ asOf: "2026-11-30T23:59:59.999Z", recordedUpTo: new Date(2026, 11, 1, 23, 59, 59, 999).toISOString() });
    expect(apiDates({ recorded: "2026-12-01" }, CONTEXT).asOf).toBe("2026-12-01T23:59:59.999Z");
  });

  it("leaves the moment to the server while the day is not over", () => {
    expect(apiDates({ to: "2026-12-23" }, CONTEXT)).toEqual({});
    expect(apiDates({}, CONTEXT)).toEqual({});
  });
});
