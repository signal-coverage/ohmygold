export interface ReportBasisProps {
  /** How the figures are valued, as a sentence. */
  children: string;
  /** The rates they were converted with, when they were. */
  rates?: RatePolicy;
}

export interface RatePolicy {
  rateSource: string;
  /** How old a rate may be before it is not used. */
  maxAgeMs: number;
}
