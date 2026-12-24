import { GripIcon } from "@/components/icons";
import { SECTION_NAMES } from "../../consts";
import { ICON, PREVIEW } from "./styles";
import type { DragPreviewProps } from "./types";

/**
 * What follows the pointer: the section's name alone, since a whole section would cover where it is going. Screen readers
 * are told in words instead.
 */
export function DragPreview({ section }: DragPreviewProps) {
  return (
    <div data-preview aria-hidden="true" className={PREVIEW}>
      <GripIcon className={ICON} />
      {SECTION_NAMES[section]}
    </div>
  );
}
