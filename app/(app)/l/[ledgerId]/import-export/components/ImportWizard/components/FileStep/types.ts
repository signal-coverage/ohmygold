import type { Draft, Upload } from "../../types";

export interface FileStepProps {
  draft: Draft;
  onCheck: (upload: Upload) => Promise<void>;
}
