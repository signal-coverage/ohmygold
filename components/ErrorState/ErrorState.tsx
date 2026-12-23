"use client";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import type { ErrorStateProps } from "./types";

export function ErrorState({ title, message, onRetry, isRetrying }: ErrorStateProps) {
  return (
    <Alert
      tone="danger"
      title={title}
      action={
        onRetry && (
          <Button size="sm" variant="secondary" isLoading={isRetrying} onPress={onRetry}>
            Reintentar
          </Button>
        )
      }
    >
      {message}
    </Alert>
  );
}
