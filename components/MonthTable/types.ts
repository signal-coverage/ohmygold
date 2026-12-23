export interface MonthTableProps<Id extends string> {
  /** The table's accessible name. */
  label: string;
  currency: string;
  columns: readonly { id: Id; header: string; signDisplay?: "always" }[];
  /** `month` is `YYYY-MM`. */
  months: readonly (Record<Id, string> & { month: string })[];
  total: Record<Id, string>;
  /** The months whose figures leave something out. */
  incompleteMonths?: ReadonlySet<string>;
}
