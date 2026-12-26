export interface ReportBasisProps {
  /** What the figures are, as a sentence. */
  children: string;
  /** The local date the report goes back to, when it leaves out what was recorded later (R18). */
  recorded?: string;
}
