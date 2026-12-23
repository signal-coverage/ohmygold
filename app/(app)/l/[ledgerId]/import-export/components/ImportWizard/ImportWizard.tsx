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
    <Card title="Importar" description="Un archivo de Excel se convierte en un libro nuevo y usted es su propietario. Primero se revisa el archivo y no se guarda nada hasta que usted confirme.">
      <div className={STAGE}>
        {stage.name === "choosing" && <FileStep draft={draft} onCheck={check} />}
        {stage.name === "refused" && (
          <>
            <StageTitle>El archivo no se puede importar</StageTitle>
            <p>No se guardó nada. Corrija lo que se indica aquí y revise el archivo otra vez.</p>
            <IssueTable issues={stage.issues} />
            <div className={ACTIONS}>
              <Button variant="secondary" onPress={back}>
                Elegir otro archivo
              </Button>
            </div>
          </>
        )}
        {stage.name === "checked" && (
          <>
            <StageTitle>El archivo se puede importar</StageTitle>
            <p>{`Todavía no se guardó nada. Esto es lo que tendría ${stage.upload.name}: compárelo con el origen del archivo.`}</p>
            <PreviewReport preview={stage.preview} />
            {stage.isImporting && (
              <Alert tone="info" title="Importando">
                Miles de operaciones pueden tardar unos minutos. Deje esta página abierta para ver el resultado.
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
