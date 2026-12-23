export interface LockFormProps {
  /** Where the lock is now, if there is one. */
  lockedThrough: string | undefined;
  /** Yesterday. */
  lastEndedDay: string;
}

export interface LockValues {
  date: string;
}
