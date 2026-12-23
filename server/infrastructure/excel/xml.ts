import { DAMAGED, refuse } from "@/server/infrastructure/excel/refuse";

/** Tags a whole workbook may have; shared by all its parts. A full workbook within the other limits stays below it. */
const MAX_TAGS = 5_000_000;

export interface Tag {
  /** As written, prefix included. */
  name: string;
  kind: "open" | "close" | "empty";
  /** Offsets of `<` and of the character after `>`. */
  start: number;
  end: number;
  attribute(name: string): string | undefined;
}

export class TagBudget {
  private left = MAX_TAGS;
  spend(): void {
    if (this.left-- === 0) refuse("el archivo es demasiado grande: tiene demasiadas celdas");
  }
}

/**
 * Drops the XML declaration and refuses constructs a spreadsheet never contains (document types, comments, CDATA,
 * processing instructions). After this, every `<` starts a plain tag, so `scanTags` and a real XML parser agree on
 * what the document says.
 */
export function plainXml(xml: string): string {
  const body = xml.replace(/^\s*<\?xml [^<>]*\?>/, "");
  return body.includes("<!") || body.includes("<?") ? refuse(DAMAGED) : body;
}

/** Visits every tag in order, in one pass over the text and without building a tree. */
export function scanTags(xml: string, budget: TagBudget, visit: (tag: Tag) => void): void {
  for (let start = xml.indexOf("<"); start !== -1; ) {
    budget.spend();
    const end = endOfTag(xml, start);
    const isClose = xml[start + 1] === "/";
    const isEmpty = xml[end - 2] === "/";
    const inner = xml.slice(start + (isClose ? 2 : 1), end - (isEmpty ? 2 : 1));
    const nameEnd = inner.search(/\s/);
    visit({
      name: nameEnd === -1 ? inner : inner.slice(0, nameEnd),
      kind: isClose ? "close" : isEmpty ? "empty" : "open",
      start,
      end,
      attribute: (name) => (nameEnd === -1 ? undefined : attributeOf(inner.slice(nameEnd), name)),
    });
    start = xml.indexOf("<", end);
  }
}

/** A `>` inside an attribute value does not end the tag. */
function endOfTag(xml: string, start: number): number {
  let quote = 0;
  for (let i = start + 1; i < xml.length; i++) {
    const char = xml.charCodeAt(i);
    if (quote !== 0) {
      if (char === quote) quote = 0;
    } else if (char === 0x22 || char === 0x27) quote = char;
    else if (char === 0x3e) return i + 1;
  }
  return refuse(DAMAGED);
}

const ENTITIES: Readonly<Record<string, string>> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&amp;": "&" };

function attributeOf(text: string, name: string): string | undefined {
  // Sticky, so each attribute must start where the last one ended: a search would retry from every character.
  const next = /\s+([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  for (let match = next.exec(text); match; match = next.exec(text)) {
    if (match[1] === name) return (match[2] ?? match[3])!.replace(/&(?:lt|gt|quot|apos|amp);/g, (entity) => ENTITIES[entity]!);
  }
  return undefined;
}
