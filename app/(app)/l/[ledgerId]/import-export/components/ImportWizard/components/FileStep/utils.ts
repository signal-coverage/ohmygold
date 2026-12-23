import type { CurrentLedger } from "@/lib/ledger/types";
import { formSchema, type Checker } from "@/lib/forms/checker";
import { MAX_UPLOAD_BYTES, WORKBOOK_EXTENSION } from "@/lib/workbook/consts";
import type { Draft, Upload } from "../../types";

const MAX_MIB = MAX_UPLOAD_BYTES / 1024 / 1024;

function checkFile(file: File | null, check: Checker<Draft>): File {
  const problem =
    file === null
      ? "Choose a file."
      : !file.name.toLowerCase().endsWith(WORKBOOK_EXTENSION)
        ? `Choose an ${WORKBOOK_EXTENSION} file. Other formats, .xls and .csv included, cannot be read.`
        : file.size === 0
          ? "The file is empty."
          : file.size > MAX_UPLOAD_BYTES
            ? `The file is larger than ${MAX_MIB} MiB.`
            : undefined;
  if (problem !== undefined) check.fail("file", problem);
  // After a failure the output is dropped, so this never stands in for a real file.
  return file ?? new File([], "");
}

/** `canReplace` is asked again here: the ledger may have been archived since the box was ticked. */
export function uploadSchema(canReplace: boolean) {
  return formSchema<Draft, Upload>((values, check) => ({
    file: checkFile(values.file, check),
    name: check.text("name", values.name, "Enter a name.", 120),
    isReplacing: canReplace && values.isReplacing,
  }));
}

/** What the reader may do here. Importing makes a ledger of their own, so an archived one is no obstacle to it. */
export function importAccess({ role, isArchived }: Pick<CurrentLedger, "role" | "isArchived">): { blockedReason?: string; canReplace: boolean; replaceNote?: string } {
  if (role === "VIEWER") return { canReplace: false, blockedReason: "You are a viewer of this ledger, so you can export it but not import." };
  if (isArchived) return { canReplace: false };
  if (role !== "OWNER") return { canReplace: false, replaceNote: "Only an owner can replace this ledger." };
  return { canReplace: true };
}
