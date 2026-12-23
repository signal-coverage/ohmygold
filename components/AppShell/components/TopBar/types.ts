export interface TopBarProps {
  /** The small-screen navigation this bar opens. Absent outside a ledger, where there is none. */
  navigation?: { id: string; isOpen: boolean; toggle: () => void };
}
