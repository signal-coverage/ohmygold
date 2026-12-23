"use client";

import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";

/** Shown inside the shell when a page throws while rendering, so the menu still works. React already logs the error. */
export default function AppError({ reset }: { error: unknown; reset: () => void }) {
  return (
    <PageHeader
      title="Algo salió mal"
      description="No se pudo mostrar esta página. Inténtelo de nuevo o abra otra desde el menú."
      actions={<Button onPress={reset}>Reintentar</Button>}
    />
  );
}
