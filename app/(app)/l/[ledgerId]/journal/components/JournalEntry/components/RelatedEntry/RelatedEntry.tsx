import { TextLink } from "@/components/TextLink";
import { anchorOf } from "../../utils";
import type { RelatedEntryProps } from "./types";

export function RelatedEntry({ operationId, children }: RelatedEntryProps) {
  return <TextLink href={`#${anchorOf(operationId)}`}>{children}</TextLink>;
}
