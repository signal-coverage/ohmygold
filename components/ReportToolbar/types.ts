import type { SelectOption } from "@/components/ui/Select";

/** What a report can be asked for. */
export interface ReportConfig {
  /** `range`: a start and an end. `openRange`: the start may be left empty. `day`: the end of one day, or now. */
  period: "range" | "openRange" | "day";
  hasCurrency?: boolean;
  /** The accounts to choose from, for a report about one. */
  accounts?: readonly SelectOption[];
}

/** What a report was asked for. The dates are local, `YYYY-MM-DD`. */
export interface ReportOptions {
  from?: string;
  to?: string;
  currency?: string;
  /** Leaves out what was recorded after this day (R18). */
  recorded?: string;
  account?: string;
}

/** What the options depend on. */
export interface ReportContext {
  today: string;
  timezone: string;
  currencies: readonly { code: string }[];
  displayCurrency: string;
}

export interface ReportToolbarProps {
  config: ReportConfig;
  context: ReportContext;
  options: ReportOptions;
  onApply: (options: ReportOptions) => void;
}

export interface ToolbarValues {
  from: string;
  to: string;
  currency: string | null;
  recorded: string;
  account: string | null;
}
