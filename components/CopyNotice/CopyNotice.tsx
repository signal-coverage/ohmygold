import { Alert } from "@/components/ui/Alert";

/** What a workbook can and cannot be trusted for (spec section 12). On every page that hands one out or takes one in. */
export function CopyNotice() {
  return (
    <Alert tone="info" title="A workbook is a copy, not a backup">
      Importing one always creates a new ledger, with new ids and its own audit trail. It never restores an existing one. The file&apos;s totals and its checksum detect
      corruption, not authenticity: anybody can edit a workbook and make it add up.
    </Alert>
  );
}
