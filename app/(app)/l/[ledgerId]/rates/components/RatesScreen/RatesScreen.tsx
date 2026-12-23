"use client";

import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { RateForm } from "../RateForm";
import { RateTable } from "../RateTable";
import { useRatesScreen } from "./hooks";
import { SCREEN } from "./styles";

export function RatesScreen() {
  const { rates, readOnlyReason, start, open, close } = useRatesScreen();
  return (
    <div className={SCREEN}>
      <PageHeader
        title="Exchange rates"
        description="What each currency was worth, and since when. A wrong rate is corrected by a new one, and both stay."
        actions={
          <Button onPress={() => open({})} disabledReason={readOnlyReason}>
            Add rate
          </Button>
        }
      />
      <QueryState query={rates} loadingLabel="Loading rates" errorTitle="The rates could not be loaded">
        {(list) => (
          <>
            <RateTable rates={list} onCorrect={(target) => open({ target })} />
            <Modal title={start?.target === undefined ? "Add rate" : "Correct rate"} isOpen={start !== undefined} onClose={close}>
              {start !== undefined && <RateForm rates={list} start={start} onDone={close} />}
            </Modal>
          </>
        )}
      </QueryState>
    </div>
  );
}
