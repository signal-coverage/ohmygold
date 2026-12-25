import { z } from "zod";

export const ledgerId = z.uuid();
export const accountId = z.uuid();
/** An instant as ISO 8601 text; the use cases take a `Date`. */
export const instant = z.iso.datetime().transform((text) => new Date(text));
/** A local calendar date `YYYY-MM-DD`; the use case checks it is a real day. */
export const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const currencyCode = z.string().min(1).max(16);

/** The same request sent again after the user accepted that it leaves money below zero. */
export const confirmed = z.boolean().optional();

export const ledgerInput = z.object({ ledgerId });

type Defined<T> = { [K in keyof T as undefined extends T[K] ? never : K]: T[K] } & { [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined> };

/**
 * Drops keys whose value is `undefined`. Zod hands back `{ x: undefined }` for an omitted optional field, and the use
 * cases (compiled with `exactOptionalPropertyTypes`) want the key absent.
 */
export function compact<T extends object>(value: T): Defined<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Defined<T>;
}
