export interface ReopenFormProps {
  /** Where the lock is now. */
  lockedThrough: string;
  /** Reopened, or given up. */
  onDone: () => void;
}

export interface ReopenValues {
  date: string;
  reason: string;
}
