"use client";

import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";

/** Shown inside the shell when a page throws while rendering, so the menu still works. React already logs the error. */
export default function AppError({ reset }: { error: unknown; reset: () => void }) {
  return (
    <PageHeader
      title="Something went wrong"
      description="This page could not be shown. Try again, or open another one from the menu."
      actions={<Button onPress={reset}>Try again</Button>}
    />
  );
}
