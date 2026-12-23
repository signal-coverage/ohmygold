export interface LockFormProps {
  /** Where the lock is now, if there is one. */
  lockedThrough: string | undefined;
  /** Yesterday, in the ledger's timezone. */
  lastEndedDay: string;
}

export interface LockValues {
  date: string;
}
