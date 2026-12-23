import { describe, expect, it } from "vitest";
import { formSchema } from "@/lib/forms/checker";

interface Values {
  name: string;
  amount: string;
}
const USD = { code: "USD", scale: 2 };
const schema = formSchema<Values, { name: string; amount: string }>((values, check) => ({
  name: check.text("name", values.name, "Ingrese un nombre."),
  amount: check.positiveAmount("amount", values.amount, USD),
}));
const problems = (values: Values) => {
  const result = schema.safeParse(values);
  return result.success ? undefined : result.error.issues.map((issue) => [issue.path[0], issue.message]);
};

describe("formSchema", () => {
  it("gives back what the builder made, trimmed and parsed", () => {
    expect(schema.parse({ name: " Rent ", amount: " 0012,50 " })).toEqual({ name: "Rent", amount: "12.50" });
    expect(schema.parse({ name: "Rent", amount: "1.500,50" })).toEqual({ name: "Rent", amount: "1500.50" });
  });

  it("reports every problem at once, each on its field", () => {
    expect(problems({ name: " ", amount: "" })).toEqual([
      ["name", "Ingrese un nombre."],
      ["amount", "Ingrese un importe."],
    ]);
  });

  it.each(["0", "0,00", ",0"])("refuses %s as a positive amount", (amount) => {
    expect(problems({ name: "a", amount })).toEqual([["amount", "Ingrese un importe mayor que cero."]]);
  });

  it.each(["0.000000000000000001", "1e5", "-5", "١٢٣", "1,234", "10.50"])("refuses %s", (amount) => {
    expect(problems({ name: "a", amount })).toHaveLength(1);
  });

  it("says what a misplaced separator does instead of reading a rate another way", () => {
    const rated = formSchema<Values, string>((values, check) => check.rate("amount", values.amount));
    expect(rated.parse({ name: "", amount: "1.250,5" })).toBe("1250.5");
    expect(rated.safeParse({ name: "", amount: "1250.50" }).error?.issues[0]?.message).toBe("El punto solo separa los miles, como en 1.500. Para los decimales use la coma, como en 1.234,50.");
    expect(rated.safeParse({ name: "", amount: "0" }).error?.issues[0]?.message).toBe("Ingrese un tipo de cambio mayor que cero, por ejemplo 1.250,50.");
  });

  it("refuses text longer than the API takes", () => {
    const long = formSchema<Values, string>((values, check) => check.text("name", values.name, "Ingrese un nombre.", 5));
    expect(long.safeParse({ name: "123456", amount: "" }).error?.issues[0]?.message).toBe("Use como máximo 5 caracteres.");
  });

  it("accepts a choice only when it is on offer", () => {
    const pick = formSchema<Values, string>((values, check) => check.choice("name", values.name, ["a", "b"], "Choose one."));
    expect(pick.parse({ name: "b", amount: "" })).toBe("b");
    expect(pick.safeParse({ name: "z", amount: "" }).success).toBe(false);
  });

  it("turns a local date and time into an instant and refuses an incomplete one", () => {
    const at = formSchema<{ at: { date: string; time: string } }, string>((values, check) => check.instant("at", values.at));
    expect(at.parse({ at: { date: "2026-12-23", time: "10:00" } })).toBe("2026-12-23T10:00:00Z");
    expect(at.safeParse({ at: { date: "", time: "10:00" } }).error?.issues[0]).toMatchObject({ path: ["at"], message: "Ingrese una fecha y una hora que existan." });
  });
});
