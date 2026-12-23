"use client";

import { PageHeader } from "@/components/PageHeader";
import { ArchiveSection } from "../ArchiveSection";
import { DisplayCurrencyForm } from "../DisplayCurrencyForm";
import { PeriodLock } from "../PeriodLock";
import { SettingsSection } from "../SettingsSection";
import { SCREEN } from "./styles";

export function SettingsScreen() {
  return (
    <div className={SCREEN}>
      <PageHeader title="Settings" description="How you read this ledger, and what can still be changed in it." />
      <SettingsSection title="Display currency" description="The currency reports open in. It is yours alone: it changes nothing in the books, nor what other members see.">
        <DisplayCurrencyForm />
      </SettingsSection>
      <SettingsSection
        title="Period lock"
        description="A locked day takes no operation and no reversal, so the reports you already used stay as they are. The lock only moves forward. It cannot be moved back, except by an owner who reopens the period with a reason that stays in the audit trail."
      >
        <PeriodLock />
      </SettingsSection>
      <SettingsSection title="Archive" description="An archived ledger can be read but never changed again. Nothing in it is deleted.">
        <ArchiveSection />
      </SettingsSection>
    </div>
  );
}
