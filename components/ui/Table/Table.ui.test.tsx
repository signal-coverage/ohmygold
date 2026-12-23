import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Table } from "@/components/ui/Table";

const ROWS = [
  { id: "1", name: "Bank", balance: "10.00" },
  { id: "2", name: "Cash", balance: "-3.00" },
];

const COLUMNS = [
  { id: "name", header: "Account", cell: (row: (typeof ROWS)[number]) => row.name, isRowHeader: true },
  { id: "balance", header: "Balance", cell: (row: (typeof ROWS)[number]) => row.balance, align: "end" as const },
];

describe("Table", () => {
  it("has a name, column headers with scope and row headers with scope", () => {
    render(<Table label="Balances" columns={COLUMNS} rows={ROWS} rowKey={(row) => row.id} />);
    const table = screen.getByRole("table", { name: "Balances" });
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual(["Account", "Balance"]);
    for (const header of headers) expect(header).toHaveAttribute("scope", "col");
    expect(within(table).getByRole("rowheader", { name: "Bank" })).toHaveAttribute("scope", "row");
    expect(within(table).getByRole("cell", { name: "-3.00" })).toBeInTheDocument();
  });

  it("shows the empty content across every column when there are no rows", () => {
    render(<Table label="Balances" columns={COLUMNS} rows={[]} rowKey={(row) => row.id} emptyContent="No balances yet" />);
    expect(screen.getByRole("cell", { name: "No balances yet" })).toHaveAttribute("colspan", "2");
  });

  it("renders a footer row for totals", () => {
    render(<Table label="Balances" columns={COLUMNS} rows={ROWS} rowKey={(row) => row.id} footer={{ name: "Total", balance: "7.00" }} />);
    expect(screen.getByRole("rowheader", { name: "Total" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "7.00" })).toBeInTheDocument();
  });
});
