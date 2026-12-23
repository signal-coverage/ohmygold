import { StoreInvariantError } from "@/server/application/errors";
import { d, type Decimal } from "@/server/domain";

/** Decimals cross the boundary as plain text: `toString()` would emit `1e-18`, which is not what we mean to store. */
export const toDbDecimal = (value: Decimal): string => value.toFixed();

export const fromDbDecimal = (text: string): Decimal => d(text);

/** `seq` is `numeric` in the database and a bigint in the ORM; the domain and the ports use plain numbers. */
export function toSeq(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(0)) throw new StoreInvariantError(`seq ${value.toString()} does not fit a JS number`);
  return Number(value);
}

export function fromSeq(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0) throw new StoreInvariantError(`seq ${value} is not a non-negative integer`);
  return BigInt(value);
}
