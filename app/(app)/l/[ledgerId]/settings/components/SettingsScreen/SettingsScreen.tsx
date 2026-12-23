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
      <PageHeader title="Configuración" description="Cómo lee usted este libro y qué se puede todavía modificar en él." />
      <SettingsSection title="Moneda de visualización" description="La moneda en la que se abren los informes. Es solo suya: no cambia nada en la contabilidad ni en lo que ven los demás miembros.">
        <DisplayCurrencyForm />
      </SettingsSection>
      <SettingsSection
        title="Bloqueo de período"
        description="Un día bloqueado no admite operaciones ni anulaciones, así que los informes que ya usó quedan como están. El bloqueo solo avanza. No se puede retroceder, salvo que un propietario reabra el período con un motivo que queda en el registro de auditoría."
      >
        <PeriodLock />
      </SettingsSection>
      <SettingsSection title="Archivar" description="Un libro archivado se puede leer, pero no volver a modificar. No se borra nada.">
        <ArchiveSection />
      </SettingsSection>
    </div>
  );
}
