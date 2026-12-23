export interface ReplaceConfirmProps {
  /** `lastSeq` of the ledger to replace: how many entries it had in the preview. */
  lastSeq: string;
  /** Entries the file would create. */
  fileEntries: number;
  /** Resolves once the import has an outcome; rejects when it is worth trying again. */
  onConfirm: () => Promise<void>;
  onBack: () => void;
}

export interface ReplaceValues {
  name: string;
}
