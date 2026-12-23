"use client";

import { OPERATION_LABELS, type OperationType } from "@/components/OperationForm";
import { Tabs } from "@/components/ui/Tabs";
import { TYPES } from "./consts";
import type { OperationTypePickerProps } from "./types";

export function OperationTypePicker({ type, onChange, children }: OperationTypePickerProps) {
  return (
    <Tabs
      label="Type of operation"
      items={TYPES.map((id) => ({ id, label: OPERATION_LABELS[id], content: children }))}
      selected={type}
      onChange={(id) => onChange(id as OperationType)}
    />
  );
}
