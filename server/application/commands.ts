import { z } from "zod";
import "@/server/application/zod-locale";
import { ValidationError } from "@/server/application/errors";
import { d } from "@/server/domain";

const DECIMAL_TEXT = /^\d+(\.\d+)?$/;

/** Plain positive decimal text, normalized so equal numbers have one spelling ("10.00" -> "10"). */
export const positiveDecimal = z
  .string()
  .regex(DECIMAL_TEXT, "debe ser un número decimal simple, como 12.5")
  .refine((text) => /[1-9]/.test(text), "debe ser mayor que cero")
  .transform((text) => d(text).toFixed());

const currencyCode = z.string().min(1).max(16);
const accountId = z.string().min(1);

const money = z.strictObject({ currency: currencyCode, amount: positiveDecimal });
const line = z.strictObject({ accountId, amount: money });
/** What it was for is a category, a label beside the command, so an expense or an income is one line. */
const oneLine = z.array(line).length(1, "debe tener exactamente una línea");

const rateOverride = z.strictObject({
  base: currencyCode,
  quote: currencyCode,
  rate: positiveDecimal,
  reason: z.string().trim().min(1, "un tipo de cambio propio necesita un motivo"),
});

const note = z.string().trim().max(500);

const common = {
  idempotencyKey: z.string().min(1).max(200),
  effectiveAt: z.iso.datetime().transform((text) => new Date(text)),
  description: note.min(1),
  externalRef: z.string().trim().min(1).max(200).optional(),
  evidenceRef: z.string().trim().min(1).max(500).optional(),
  rateOverrides: z.array(rateOverride).optional(),
};

/** For the types that take a category: its name titles the movement when there is no description. */
const categorized = { ...common, description: note };

const openingCost = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("EXPLICIT"), functional: money }),
  z.strictObject({ kind: z.literal("ASSUMED_AT_MARKET") }),
]);

export const postCommandSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...common, type: z.literal("OPENING_BALANCE"), accountId, amount: money, cost: openingCost.optional() }),
  z.strictObject({ ...categorized, type: z.literal("INCOME"), assetAccountId: accountId, incomeLines: oneLine }),
  z.strictObject({ ...categorized, type: z.literal("EXPENSE"), assetAccountId: accountId, lines: oneLine }),
  z.strictObject({ ...categorized, type: z.literal("TRANSFER"), fromAccountId: accountId, toAccountId: accountId, amount: money }),
  z.strictObject({
    ...categorized,
    type: z.literal("CONVERSION"),
    fromAccountId: accountId,
    toAccountId: accountId,
    from: money,
    to: money,
    executedFunctional: money.optional(),
  }),
  z.strictObject({
    ...common,
    type: z.literal("ADJUSTMENT"),
    accountId,
    direction: z.enum(["INCREASE", "DECREASE"]),
    amount: money,
    reason: z.string().trim().min(1).max(500),
  }),
]);

export type PostCommand = z.output<typeof postCommandSchema>;
export type OperationType = PostCommand["type"];
export type MoneyInput = z.output<typeof money>;

/** Validates untrusted input. Throws a `ValidationError` listing every problem as `path: message`. */
export function parsePostCommand(input: unknown): PostCommand {
  const result = postCommandSchema.safeParse(input);
  if (result.success) return result.data;
  throw new ValidationError(result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`));
}

/** Every account a command names, with where it appears. */
function accountRefs(command: PostCommand): [path: string, id: string][] {
  const lines = (path: string, list: readonly { accountId: string }[]): [string, string][] => list.map((l, i) => [`${path}.${i}.accountId`, l.accountId]);
  switch (command.type) {
    case "OPENING_BALANCE":
    case "ADJUSTMENT":
      return [["accountId", command.accountId]];
    case "INCOME":
      return [["assetAccountId", command.assetAccountId], ...lines("incomeLines", command.incomeLines)];
    case "EXPENSE":
      return [["assetAccountId", command.assetAccountId], ...lines("lines", command.lines)];
    case "TRANSFER":
    case "CONVERSION":
      return [["fromAccountId", command.fromAccountId], ["toAccountId", command.toAccountId]];
  }
}

const UUID = z.uuid();

/**
 * Account ids reach the database as `uuid`, so a malformed one must stop here as a `ValidationError` and not surface as a
 * database type error. It lives apart from `parsePostCommand` so the pure planners can be tested with readable ids.
 */
export function requireUuidAccountIds(command: PostCommand): void {
  const bad = accountRefs(command).filter(([, id]) => !UUID.safeParse(id).success);
  if (bad.length > 0) throw new ValidationError(bad.map(([path]) => `${path}: debe ser el identificador de una cuenta (UUID)`));
}

/**
 * Accepted because screens still send them, and ignored by the rules. They never reach the record: it is append-only and
 * read back with the schema above, which is going to stop accepting them.
 */
const IGNORED_KEYS: ReadonlySet<string> = new Set(["cost", "executedFunctional", "rateOverrides"]);

function withoutIgnored(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutIgnored);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => (IGNORED_KEYS.has(key) ? [] : [[key, withoutIgnored(child)]])));
}

/**
 * What the operation records as its payload: the validated command except the idempotency key and the ignored keys.
 * Two submissions with the same key are "the same request" exactly when their payloads are equal.
 */
export function commandPayload(command: PostCommand): Record<string, unknown> {
  const { idempotencyKey: _key, effectiveAt, ...rest } = command;
  void _key;
  return { ...(withoutIgnored(rest) as Record<string, unknown>), effectiveAt: effectiveAt.toISOString() };
}
