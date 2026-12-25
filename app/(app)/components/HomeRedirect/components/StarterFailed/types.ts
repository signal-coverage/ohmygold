export interface StarterFailedProps {
  /** Whatever the attempt to prepare the wallet threw. */
  error: unknown;
  onRetry: () => void;
}
