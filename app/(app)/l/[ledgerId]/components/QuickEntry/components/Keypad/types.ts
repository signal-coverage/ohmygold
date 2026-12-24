import type { KeypadKey } from "../../types";

export interface KeypadProps {
  onKey: (key: KeypadKey) => void;
}
