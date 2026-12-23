import { useLayoutEffect, useRef, useState } from "react";
import { useIdempotencyKey } from "@/lib/forms/idempotency";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshLedger } from "@/lib/ledger/refresh";
import { importWorkbook, previewWorkbook } from "@/lib/workbook/client";
import { CHOOSING, EMPTY_DRAFT } from "./consts";
import type { Draft, ImportWizardState, Stage, Upload } from "./types";
import { issuesOf, outcomeOf, sameBytes } from "./utils";

/**
 * File, report, confirmation. The id of the new ledger belongs to the bytes of the file: it survives lost replies and
 * choosing the same file again, and only changes with another file or once the import is known to have succeeded.
 */
export function useImportWizard(): ImportWizardState {
  const { ledgerId: currentId } = useCurrentLedger();
  const refreshLedger = useRefreshLedger();
  const { key: newLedgerId, reset: renewLedgerId } = useIdempotencyKey();
  const [stage, setStage] = useState<Stage>(CHOOSING);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const lastBytes = useRef<Uint8Array>(undefined);

  // The router keeps a page that was left mounted. A report would be out of date on the way back; an import goes on.
  useLayoutEffect(() => () => setStage((current) => (current.name === "checked" && current.isImporting ? current : CHOOSING)), []);

  async function check(chosen: Upload) {
    const bytes = new Uint8Array(await chosen.file.arrayBuffer());
    if (lastBytes.current !== undefined && !sameBytes(lastBytes.current, bytes)) renewLedgerId();
    lastBytes.current = bytes;
    // A copy in memory: every request sends the very bytes that were checked, whatever happens to the file on disk.
    const upload = { ...chosen, file: new File([bytes], chosen.file.name) };
    setDraft(upload);
    try {
      const preview = await previewWorkbook({ file: upload.file, name: upload.name, ...(upload.isReplacing && { replaceLedgerId: currentId }) });
      setStage(preview.ok ? { name: "checked", upload, preview, target: upload.isReplacing ? preview.target : undefined, isImporting: false } : { name: "refused", issues: preview.issues });
    } catch (error) {
      const issues = issuesOf(error);
      if (!issues) throw error;
      setStage({ name: "refused", issues });
    }
  }

  async function runImport() {
    if (stage.name !== "checked") return;
    const { upload, target } = stage;
    setStage({ ...stage, isImporting: true });
    try {
      const result = await importWorkbook({
        file: upload.file,
        name: upload.name,
        ledgerId: newLedgerId,
        ...(target && { replace: { ledgerId: target.ledgerId, expectedLastSeq: target.lastSeq } }),
      });
      renewLedgerId();
      lastBytes.current = undefined;
      setDraft(EMPTY_DRAFT);
      setStage({ name: "done", outcome: outcomeOf(result), ledgerId: result.ledgerId });
    } catch (error) {
      const issues = issuesOf(error);
      setStage(issues ? { name: "refused", issues } : { ...stage, isImporting: false });
      if (!issues) throw error;
    } finally {
      // Whatever the answer: when it is lost, the new ledger may exist and the old one be archived all the same.
      void refreshLedger();
    }
  }

  return { stage, draft, check, runImport, back: () => setStage(CHOOSING) };
}
