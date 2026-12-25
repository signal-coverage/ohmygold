import type { AccountRow, WorkbookData } from "@/server/application/workbook/model";
import { META_LABELS, SHEETS, subtypeLabel, systemLabel, valueLabel, type MetaField, type SheetName } from "@/server/application/workbook/schema";

/** Sheets with content of their own. `Tags` has no table behind it yet and `Instructions` is fixed text. */
export type DataSheet = Exclude<SheetName, "Tags" | "Instructions">;

type Cells = Record<string, string | undefined>;

/** The data rows of every sheet as the file shows them, each aligned with the sheet's `columns`; a blank cell is an empty string. */
export function toRows(data: WorkbookData): Record<DataSheet, string[][]> {
  const { meta } = data;
  const table = (sheet: DataSheet, rows: readonly Cells[]): string[][] => rows.map((cells) => SHEETS[sheet].columns.map((column) => cells[column] ?? ""));
  const account = (a: AccountRow): Cells => ({
    Key: a.key,
    Parent: a.parent,
    Name: a.name,
    Kind: valueLabel(a.kind),
    Subtype: subtypeLabel(a.subtype),
    Currency: a.currency,
    OpenedAt: a.openedAt,
    Status: valueLabel(a.status),
    System: a.systemKey === undefined ? undefined : systemLabel(a.systemKey),
  });
  const fields: [MetaField, string][] = [
    ["SchemaVersion", String(meta.schemaVersion)],
    ["ExportCode", meta.exportCode],
    ["FunctionalCurrency", meta.functionalCurrency],
    ["RuleVersion", String(meta.ruleVersion)],
    ["ExportedAt", meta.exportedAt],
    ...(meta.auditHead ? ([["AuditHeadSeq", String(meta.auditHead.seq)], ["AuditHeadHash", meta.auditHead.hash]] as [MetaField, string][]) : []),
  ];

  return {
    Meta: table("Meta", fields.map(([field, Value]) => ({ Field: META_LABELS[field], Value }))),
    Currencies: table("Currencies", data.currencies.map((c) => ({ Code: c.code, Kind: valueLabel(c.kind), Scale: String(c.scale) }))),
    Accounts: table("Accounts", data.accounts.map(account)),
    Categories: table(
      "Categories",
      data.categories.map((c) => ({ Key: c.key, Type: valueLabel(c.type), Name: c.name, Icon: valueLabel(c.icon), Colour: valueLabel(c.colour), Status: valueLabel(c.status) })),
    ),
    Rates: table(
      "Rates",
      data.rates.map((r) => ({
        Key: r.key,
        Base: r.base,
        Quote: r.quote,
        Rate: r.rate,
        EffectiveAt: r.effectiveAt,
        Source: r.source,
        SourceType: valueLabel(r.sourceType),
        Supersedes: r.supersedes,
      })),
    ),
    Operations: table(
      "Operations",
      data.operations.map((o) => ({
        Key: o.key,
        Type: valueLabel(o.type),
        EffectiveAt: o.effectiveAt,
        Description: o.description,
        ExternalRef: o.externalRef,
        EvidenceRef: o.evidenceRef,
        Reverses: o.reverses,
        Supersedes: o.supersedes,
        RuleVersion: String(o.ruleVersion),
        Payload: JSON.stringify(o.payload),
        Category: o.category,
        OriginalRecordedAt: o.originalRecordedAt,
        OriginalCreatedBy: o.originalCreatedBy,
        LotOrder: o.lotOrder?.join(" "),
        Summary: o.summary,
      })),
    ),
    Journal: table("Journal", data.journal.map((j) => ({ AccountKey: j.accountKey, Currency: j.currency, Native: j.native, Functional: j.functional }))),
  };
}
