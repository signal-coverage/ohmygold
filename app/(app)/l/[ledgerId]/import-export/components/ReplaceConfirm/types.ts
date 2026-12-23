export interface ReplaceConfirmProps {
  /** Resolves once the import has an outcome; rejects when it is worth trying again. */
  onConfirm: () => Promise<void>;
  onBack: () => void;
}

export interface ReplaceValues {
  name: string;
}
