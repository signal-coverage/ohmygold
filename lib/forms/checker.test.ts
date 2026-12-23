import { describe, expect, it } from "vitest";
import { formSchema } from "@/lib/forms/checker";

interface Values {
  name: string;
  amount: string;
}
const USD = { code: "USD", scale: 2 };
const schema = formSchema<Values, { name: string; amount: string }>((values, check) => ({
  name: check.text("name", values.name, "Enter a name."),
  amount: check.positiveAmount("amount", values.amount, USD),
}));
const problems = (values: Values) => {
  const result = schema.safeParse(values);
  return result.success ? undefined : result.error.issues.map((issue) => [issue.path[0], issue.message]);
};

describe("formSchema", () => {
  it("gives back what the builder made, trimmed and parsed", () => {
    expect(schema.parse({ name: " Rent ", amount: " 0012.50 " })).toEqual({ name: "Rent", amount: "12.50" });
  });

  it("reports every problem at once, each on its field", () => {
    expect(problems({ name: " ", amount: "" })).toEqual([
      ["name", "Enter a name."],
      ["amount", "Enter an amount."],
    ]);
  });

  it.each(["0", "0.00", ".0"])("refuses %s as a positive amount", (amount) => {
    expect(problems({ name: "a", amount })).toEqual([["amount", "Enter an amount greater than zero."]]);
  });

  it.each(["0.000000000000000001", "1e5", "-5", "١٢٣", "1.234", "1,5"])("refuses %s", (amount) => {
    expect(problems({ name: "a", amount })).toHaveLength(1);
  });

  it("refuses text longer than the API takes", () => {
    const long = formSchema<Values, string>((values, check) => check.text("name", values.name, "Enter a name.", 5));
    expect(long.safeParse({ name: "123456", amount: "" }).error?.issues[0]?.message).toBe("Use at most 5 characters.");
  });

  it("accepts a choice only when it is on offer", () => {
    const pick = formSchema<Values, string>((values, check) => check.choice("name", values.name, ["a", "b"], "Choose one."));
    expect(pick.parse({ name: "b", amount: "" })).toBe("b");
    expect(pick.safeParse({ name: "z", amount: "" }).success).toBe(false);
  });

  it("turns a local date and time into an instant and refuses an incomplete one", () => {
    const at = formSchema<{ at: { date: string; time: string } }, string>((values, check) => check.instant("at", values.at, "America/Argentina/Buenos_Aires"));
    expect(at.parse({ at: { date: "2026-12-23", time: "10:00" } })).toBe("2026-12-23T13:00:00Z");
    expect(at.safeParse({ at: { date: "", time: "10:00" } }).error?.issues[0]).toMatchObject({ path: ["at"], message: "Enter a date and a time that exist." });
  });
});
