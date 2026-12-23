"use client";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { IssueTable } from "../IssueTable";
import { PreviewReport } from "../PreviewReport";
import { ReplaceConfirm } from "../ReplaceConfirm";
import { FileStep } from "./components/FileStep";
import { ImportConfirm } from "./components/ImportConfirm";
import { ImportResult } from "./components/ImportResult";
import { StageTitle } from "./components/StageTitle";
import { useImportWizard } from "./hooks";
import { ACTIONS, STAGE } from "./styles";

export function ImportWizard() {
  const { stage, draft, check, runImport, back } = useImportWizard();
  return (
    <Card title="Import" description="A workbook becomes a new ledger, and you its owner. The file is checked first, and nothing is stored until you confirm.">
      <div className={STAGE}>
        {stage.name === "choosing" && <FileStep draft={draft} onCheck={check} />}
        {stage.name === "refused" && (
          <>
            <StageTitle>The file cannot be imported</StageTitle>
            <p>Nothing was stored. Correct what is listed here and check the file again.</p>
            <IssueTable issues={stage.issues} />
            <div className={ACTIONS}>
              <Button variant="secondary" onPress={back}>
                Choose another file
              </Button>
            </div>
          </>
        )}
        {stage.name === "checked" && (
          <>
            <StageTitle>The file can be imported</StageTitle>
            <p>{`Nothing has been stored yet. This is what ${stage.upload.name} would hold: compare it with where the file came from.`}</p>
            <PreviewReport preview={stage.preview} />
            {stage.isImporting && (
              <Alert tone="info" title="Importing">
                Thousands of operations can take a few minutes. Keep this page open to see the result.
              </Alert>
            )}
            {stage.target === undefined ? (
              <ImportConfirm onConfirm={runImport} onBack={back} />
            ) : (
              <ReplaceConfirm lastSeq={stage.target.lastSeq} fileEntries={stage.preview.summary.entries} onConfirm={runImport} onBack={back} />
            )}
          </>
        )}
        {stage.name === "done" && <ImportResult outcome={stage.outcome} ledgerId={stage.ledgerId} onRestart={back} />}
      </div>
    </Card>
  );
}
