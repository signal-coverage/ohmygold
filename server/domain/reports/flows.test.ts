import { describe, expect, it } from "vitest";
import { cashFlow, incomeExpense } from "@/server/domain/reports/flows";
import { acct, entry } from "@/server/domain/reports/fixtures";

const accounts = [
  acct("bank", "ASSET", { currency: "ARS" }),
  acct("bank2", "ASSET", { currency: "ARS" }),
  acct("usd", "ASSET", { currency: "USD" }),
  acct("salary", "INCOME", { name: "Salary" }),
  acct("food", "EXPENSE", { name: "Food" }),
  acct("spending", "EXPENSE", { name: "Gastos", systemKey: "EXPENSES" }),
  acct("earnings", "INCOME", { name: "Ingresos", systemKey: "INCOME" }),
  acct("unreconciled", "EXPENSE", { name: "Diferencia sin conciliar", systemKey: "UNRECONCILED_DIFFERENCE" }),
  acct("opening", "EQUITY", { systemKey: "OPENING_BALANCES" }),
  acct("clearing-ars", "ASSET", { currency: "ARS", systemKey: "FX_CLEARING:ARS" }),
  acct("clearing-usd", "ASSET", { currency: "USD", systemKey: "FX_CLEARING:USD" }),
];

/** A posting of `amount` of `currency`, debit positive. */
const line = (account: string, currency: string, amount: string) => [account, currency, amount, amount] as const;

const salary = entry({ id: "e1", seq: 1, at: "2026-02-10T15:00:00Z", lines: [line("bank", "ARS", "1000"), line("salary", "ARS", "-1000")] });
const lunch = entry({ id: "e2", seq: 2, at: "2026-03-05T15:00:00Z", lines: [line("food", "ARS", "300"), line("bank", "ARS", "-300")] });
const downward = entry({ id: "a1", seq: 9, at: "2026-03-20T15:00:00Z", lines: [line("unreconciled", "ARS", "1000"), line("bank", "ARS", "-1000")] });
const base = { accounts, from: "2026-02-01", to: "2026-03-31", order: ["ARS", "USD"] };

describe("incomeExpense", () => {
  const march = { ...base, from: "2026-03-01" };
  const at = "2026-03-05T15:00:00Z";
  const month = [
    entry({ id: "m1", seq: 1, at, lines: [line("bank", "ARS", "50000"), line("opening", "ARS", "-50000")] }),
    entry({ id: "m2", seq: 2, at, lines: [line("bank", "ARS", "500000"), line("salary", "ARS", "-500000")] }),
    entry({ id: "m3", seq: 3, at, lines: [line("food", "ARS", "100000"), line("bank", "ARS", "-100000")] }),
    entry({ id: "m4", seq: 4, at, lines: [line("usd", "USD", "200"), line("salary", "USD", "-200")] }),
    entry({ id: "m5", seq: 5, at, lines: [line("bank", "ARS", "-125000"), line("clearing-ars", "ARS", "125000"), line("clearing-usd", "USD", "-100"), line("usd", "USD", "100")] }),
    entry({ id: "m6", seq: 6, at, lines: [line("bank2", "ARS", "10000"), line("bank", "ARS", "-10000")] }),
    downward,
    entry({ id: "m7", seq: 7, at, lines: [line("food", "ARS", "5000"), line("bank", "ARS", "-5000")] }),
    entry({ id: "m8", seq: 8, at, kind: "REVERSAL", reverses: "m7", lines: [line("food", "ARS", "-5000"), line("bank", "ARS", "5000")] }),
  ];

  it("reports each currency on its own, with adjustments in no total", () => {
    expect(incomeExpense({ ...march, entries: month })).toStrictEqual({
      from: "2026-03-01",
      to: "2026-03-31",
      currencies: [
        {
          currency: "ARS",
          months: [{ month: "2026-03", income: "500000", expense: "100000", net: "400000" }],
          categories: [
            { accountId: "salary", name: "Salary", kind: "INCOME", byMonth: { "2026-03": "500000" }, total: "500000" },
            { accountId: "food", name: "Food", kind: "EXPENSE", byMonth: { "2026-03": "100000" }, total: "100000" },
          ],
          totals: { income: "500000", expense: "100000", net: "400000" },
          unreconciled: { byMonth: { "2026-03": "-1000" }, total: "-1000" },
        },
        {
          currency: "USD",
          months: [{ month: "2026-03", income: "200", expense: "0", net: "200" }],
          categories: [{ accountId: "salary", name: "Salary", kind: "INCOME", byMonth: { "2026-03": "200" }, total: "200" }],
          totals: { income: "200", expense: "0", net: "200" },
          unreconciled: { byMonth: {}, total: "0" },
        },
      ],
    });
  });

  it("lists the currencies in the order given", () => {
    const report = incomeExpense({ ...march, order: ["USD", "ARS"], entries: month });
    expect(report.currencies.map((c) => c.currency)).toEqual(["USD", "ARS"]);
  });

  it("gives a currency that only had an adjustment its own block", () => {
    expect(incomeExpense({ ...march, entries: [downward] }).currencies).toStrictEqual([
      {
        currency: "ARS",
        months: [{ month: "2026-03", income: "0", expense: "0", net: "0" }],
        categories: [],
        totals: { income: "0", expense: "0", net: "0" },
        unreconciled: { byMonth: { "2026-03": "-1000" }, total: "-1000" },
      },
    ]);
  });

  it("signs an upward adjustment as money that appeared", () => {
    const upward = entry({ id: "a2", seq: 2, at, lines: [line("bank", "ARS", "400"), line("unreconciled", "ARS", "-400")] });
    expect(incomeExpense({ ...march, entries: [upward, downward] }).currencies[0]?.unreconciled).toEqual({ byMonth: { "2026-03": "-600" }, total: "-600" });
  });

  it("buckets income and expense by local month, every month of the range listed", () => {
    expect(incomeExpense({ ...base, entries: [salary, lunch] }).currencies[0]?.months).toEqual([
      { month: "2026-02", income: "1000", expense: "0", net: "1000" },
      { month: "2026-03", income: "0", expense: "300", net: "-300" },
    ]);
  });

  it("has no block for what only moved money between own accounts", () => {
    const transfer = entry({ id: "e6", seq: 6, at: "2026-03-09T15:00:00Z", lines: [line("bank2", "ARS", "50"), line("bank", "ARS", "-50")] });
    expect(incomeExpense({ ...base, entries: [transfer] }).currencies).toEqual([]);
  });

  it("buckets an entry typed at 22:00 on the last day of a month in that month", () => {
    const lateNight = entry({ id: "e7", seq: 7, at: "2026-02-28T22:00:00Z", lines: [line("food", "ARS", "10"), line("bank", "ARS", "-10")] });
    expect(incomeExpense({ ...base, entries: [lateNight] }).currencies[0]?.categories[0]?.byMonth).toEqual({ "2026-02": "10" });
  });

  it("leaves out entries outside the range", () => {
    const [block] = incomeExpense({ ...base, from: "2026-03-01", entries: [salary, lunch] }).currencies;
    expect(block?.months.map((m) => m.month)).toEqual(["2026-03"]);
    expect(block?.totals.income).toBe("0");
  });
});

describe("incomeExpense by category", () => {
  const eating = { id: "c-eating", name: "Eating out", type: "EXPENSE" };
  const work = { id: "c-work", name: "Work", type: "INCOME" };
  const spent = (id: string, seq: number, account: string, amount: string) =>
    entry({ id, seq, at: "2026-03-05T15:00:00Z", lines: [line(account, "ARS", amount), line("bank", "ARS", `-${amount}`)] });

  it("groups labelled operations by category", () => {
    // The same category on a system posting and on an account of the old books.
    const card = spent("s1", 1, "spending", "1200");
    const old = spent("s2", 2, "food", "300");
    const unlabelled = spent("s3", 3, "spending", "40");
    const paid = entry({ id: "s5", seq: 5, at: "2026-03-06T15:00:00Z", lines: [line("bank", "ARS", "5000"), line("earnings", "ARS", "-5000")] });
    const labels = new Map([["op-s1", eating], ["op-s2", eating], ["op-s5", work]]);

    const [block] = incomeExpense({ ...base, labels, entries: [card, old, unlabelled, paid] }).currencies;

    expect(block?.categories.map((c) => [c.accountId, c.name, c.kind, c.total])).toEqual([
      ["c-work", "Work", "INCOME", "5000"],
      ["c-eating", "Eating out", "EXPENSE", "1500"],
      ["spending", "Gastos", "EXPENSE", "40"],
    ]);
    expect(block?.totals).toEqual({ income: "5000", expense: "1540", net: "3460" });
  });

  it("nets a reversal out inside its category", () => {
    const lunch = spent("s1", 1, "spending", "300");
    const dinner = spent("s2", 2, "spending", "100");
    const reversal = entry({ id: "s3", seq: 3, at: "2026-03-06T15:00:00Z", kind: "REVERSAL", reverses: "s1", lines: [line("spending", "ARS", "-300"), line("bank", "ARS", "300")] });
    const labels = new Map([["op-s1", eating], ["op-s2", eating], ["op-s3", eating]]);

    const [block] = incomeExpense({ ...base, labels, entries: [lunch, dinner, reversal] }).currencies;

    expect(block?.categories.map((c) => [c.accountId, c.total])).toEqual([["c-eating", "100"]]);
  });

  it("keeps tax withheld from labelled income out of the income category", () => {
    const salaryNet = entry({ id: "s1", seq: 1, at: "2026-03-05T15:00:00Z", lines: [line("bank", "ARS", "800"), line("earnings", "ARS", "-1000"), line("food", "ARS", "200")] });

    const [block] = incomeExpense({ ...base, labels: new Map([["op-s1", work]]), entries: [salaryNet] }).currencies;

    expect(block?.categories.map((c) => [c.accountId, c.kind, c.total])).toEqual([
      ["c-work", "INCOME", "1000"],
      ["food", "EXPENSE", "200"],
    ]);
  });
});

describe("cashFlow", () => {
  type Lines = Parameters<typeof entry>[0]["lines"];
  /** An entry and the type of its operation. */
  const movement = (type: string, id: string, date: string, lines: Lines, reverses?: string) => ({
    type,
    entry: entry({ id, seq: 1, at: `${date}T12:00:00Z`, lines, ...(reverses !== undefined && { kind: "REVERSAL", reverses }) }),
  });
  type Movement = ReturnType<typeof movement>;
  const annulment = (of: Movement, id: string, date: string) =>
    movement("REVERSAL", id, date, of.entry.postings.map((p) => line(p.accountId, p.currency.code, p.amount.negated().toFixed())), of.entry.id);
  const cashFlowOf = (movements: readonly Movement[], from: string, to: string, order = ["ARS", "USD", "ETH"]) =>
    cashFlow({
      entries: movements.map((m) => m.entry),
      operations: new Map(movements.map((m) => [m.entry.operationId, { type: m.type }])),
      accounts: [...accounts, acct("ether", "ASSET", { currency: "ETH" }), acct("card", "LIABILITY", { currency: "ARS" })],
      from,
      to,
      order,
    });
  const figures = (opening: string, inflow: string, outflow: string, net: string, conversions: string, adjustments: string, closing: string) => ({
    opening,
    inflow,
    outflow,
    net,
    conversions,
    adjustments,
    closing,
  });
  const nothing = figures("0", "0", "0", "0", "0", "0", "0");

  const opened = movement("OPENING_BALANCE", "o1", "2026-01-02", [line("bank", "ARS", "100000"), line("opening", "ARS", "-100000")]);
  const earned = movement("INCOME", "i1", "2026-01-05", [line("bank", "ARS", "50000"), line("earnings", "ARS", "-50000")]);
  const spent = movement("EXPENSE", "x1", "2026-01-10", [line("spending", "ARS", "20000"), line("bank", "ARS", "-20000")]);
  const bought = movement("CONVERSION", "c1", "2026-01-12", [line("bank", "ARS", "-25000"), line("clearing-ars", "ARS", "25000"), line("clearing-usd", "USD", "-20"), line("usd", "USD", "20")]);
  const short = movement("ADJUSTMENT", "a1", "2026-01-15", [line("unreconciled", "ARS", "1000"), line("bank", "ARS", "-1000")]);
  const moved = movement("TRANSFER", "t1", "2026-01-18", [line("bank2", "ARS", "10000"), line("bank", "ARS", "-10000")]);
  const mistake = movement("EXPENSE", "x2", "2026-01-20", [line("spending", "ARS", "5000"), line("bank", "ARS", "-5000")]);
  // Dated in February by hand; by default it would take the date of the expense.
  const annulled = annulment(mistake, "r1", "2026-02-03");
  const books = [opened, earned, spent, bought, short, moved, mistake, annulled];

  it("opens, moves and closes each currency month by month", () => {
    expect(cashFlowOf(books, "2026-01-01", "2026-02-28")).toStrictEqual({
      from: "2026-01-01",
      to: "2026-02-28",
      currencies: [
        {
          currency: "ARS",
          months: [
            { month: "2026-01", ...figures("0", "50000", "25000", "25000", "-25000", "99000", "99000") },
            { month: "2026-02", ...figures("99000", "0", "-5000", "5000", "0", "0", "104000") },
          ],
          total: figures("0", "50000", "20000", "30000", "-25000", "99000", "104000"),
        },
        {
          currency: "USD",
          months: [
            { month: "2026-01", ...figures("0", "0", "0", "0", "20", "0", "20") },
            { month: "2026-02", ...figures("20", "0", "0", "0", "0", "0", "20") },
          ],
          total: figures("0", "0", "0", "0", "20", "0", "20"),
        },
      ],
    });
  });

  it("carries every earlier movement into the opening balance, whatever its type", () => {
    const { currencies } = cashFlowOf(books, "2026-02-01", "2026-02-28");
    expect(currencies.map((c) => [c.currency, c.total])).toStrictEqual([
      ["ARS", figures("99000", "0", "-5000", "5000", "0", "0", "104000")],
      ["USD", figures("20", "0", "0", "0", "0", "0", "20")],
    ]);
  });

  it("cancels an annulled movement in the column it was counted in", () => {
    const up = movement("ADJUSTMENT", "a2", "2026-03-02", [line("bank", "ARS", "300"), line("unreconciled", "ARS", "-300")]);
    const dollars = movement("OPENING_BALANCE", "o2", "2026-03-03", [line("usd", "USD", "100"), line("opening", "USD", "-100")]);
    const swap = movement("CONVERSION", "c2", "2026-03-04", [line("bank", "ARS", "-1000"), line("clearing-ars", "ARS", "1000"), line("clearing-usd", "USD", "-1"), line("usd", "USD", "1")]);
    const all = [up, dollars, swap, annulment(up, "r2", "2026-04-02"), annulment(dollars, "r3", "2026-04-03"), annulment(swap, "r4", "2026-04-04")];

    const [ars, usd] = cashFlowOf(all, "2026-03-01", "2026-04-30").currencies;

    expect(ars?.months).toStrictEqual([
      { month: "2026-03", ...figures("0", "0", "0", "0", "-1000", "300", "-700") },
      { month: "2026-04", ...figures("-700", "0", "0", "0", "1000", "-300", "0") },
    ]);
    expect(ars?.total).toStrictEqual(nothing);
    expect(usd?.months).toStrictEqual([
      { month: "2026-03", ...figures("0", "0", "0", "0", "1", "100", "101") },
      { month: "2026-04", ...figures("101", "0", "0", "0", "-1", "-100", "0") },
    ]);
    expect(usd?.total).toStrictEqual(nothing);
  });

  it("keeps every digit of the smallest amount of a currency", () => {
    const dust = movement("INCOME", "i2", "2026-03-05", [line("ether", "ETH", "0.000000000000000001"), line("earnings", "ETH", "-0.000000000000000001")]);
    expect(cashFlowOf([dust], "2026-03-01", "2026-03-31").currencies[0]?.total).toStrictEqual(
      figures("0", "0.000000000000000001", "0", "0.000000000000000001", "0", "0", "0.000000000000000001"),
    );
  });

  it("counts as inflow what reached the accounts, net of withholdings", () => {
    const paid = movement("INCOME", "i3", "2026-03-05", [line("bank", "ARS", "800"), line("earnings", "ARS", "-1000"), line("food", "ARS", "200")]);
    expect(cashFlowOf([paid], "2026-03-01", "2026-03-31").currencies[0]?.total).toStrictEqual(figures("0", "800", "0", "800", "0", "0", "800"));
  });

  it("has a block for a carried balance without movements, and none for a currency with neither", () => {
    const sold = movement("EXPENSE", "x3", "2026-01-25", [line("spending", "USD", "20"), line("usd", "USD", "-20")]);
    const [ars, ...others] = cashFlowOf([...books, sold], "2026-03-01", "2026-03-31").currencies;
    expect(others).toEqual([]);
    expect(ars?.months).toStrictEqual([{ month: "2026-03", ...figures("104000", "0", "0", "0", "0", "0", "104000") }]);
  });

  it("looks only at the user's money accounts", () => {
    const owed = movement("OPENING_BALANCE", "o3", "2026-03-05", [line("card", "ARS", "-500"), line("opening", "ARS", "500")]);
    expect(cashFlowOf([owed], "2026-03-01", "2026-03-31").currencies).toEqual([]);
  });

  it("leaves out what is dated after the range", () => {
    expect(cashFlowOf(books, "2026-01-01", "2026-01-31").currencies[0]?.total.closing).toBe("99000");
  });

  // The generic command accepts the books' own clearing account: such a transfer must not make money vanish from the closing.
  it("closes at what the accounts hold even when a transfer's other side is not one of them", () => {
    const away = movement("TRANSFER", "t2", "2026-03-05", [line("bank", "ARS", "-4000"), line("clearing-ars", "ARS", "4000")]);
    expect(cashFlowOf([...books, away], "2026-03-01", "2026-03-31").currencies[0]?.total).toStrictEqual(figures("104000", "0", "0", "0", "0", "-4000", "100000"));
  });

  it("lists the currencies in the order given", () => {
    expect(cashFlowOf(books, "2026-01-01", "2026-01-31", ["USD", "ARS"]).currencies.map((c) => c.currency)).toEqual(["USD", "ARS"]);
  });
});
