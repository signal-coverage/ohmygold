export interface ReportBasisProps {
  /** How the figures are valued, as a sentence. */
  children: string;
  /** The rates they were converted with, when they were. */
  rates?: RatePolicy;
  /** The local date the report goes back to, when it leaves out what was recorded later (R18). */
  recorded?: string;
}

export interface RatePolicy {
  rateSource: string;
  /** How old a rate may be before it is not used. */
  maxAgeMs: number;
}
