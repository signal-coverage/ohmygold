import { TextLink } from "@/components/TextLink";
import { Alert } from "@/components/ui/Alert";
import type { DuplicateWarningProps } from "./types";

/** R11: the operation was recorded all the same; only its author knows whether it is one too many. */
export function DuplicateWarning({ journalPath }: DuplicateWarningProps) {
  return (
    <Alert tone="warning" title="This may be a duplicate" action={<TextLink href={journalPath}>Open the journal</TextLink>}>
      It was recorded, but another operation has the same account, date, amount and description. If it is one too many, reverse it in the journal.
    </Alert>
  );
}
