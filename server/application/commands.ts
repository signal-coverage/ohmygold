import { z } from "zod";
import { ValidationError } from "@/server/application/errors";
import { d } from "@/server/domain";

const DECIMAL_TEXT = /^\d+(\.\d+)?$/;

/** Plain positive decimal text, normalized so equal numbers have one spelling ("10.00" -> "10"). */
export const positiveDecimal = z
  .string()
  .regex(DECIMAL_TEXT, "must be plain decimal text such as 12.5")
  .refine((text) => /[1-9]/.test(text), "must be greater than zero")
  .transform((text) => d(text).toFixed());

const currencyCode = z.string().min(1).max(16);
const accountId = z.string().min(1);

const money = z.strictObject({ currency: currencyCode, amount: positiveDecimal });
const line = z.strictObject({ accountId, amount: money });
const lines = z.array(line).min(1);

const rateOverride = z.strictObject({
  base: currencyCode,
  quote: currencyCode,
  rate: positiveDecimal,
  reason: z.string().trim().min(1, "a rate override needs a reason"),
});

const fee = z.strictObject({ amount: money, expenseAccountId: accountId });

const common = {
  idempotencyKey: z.string().min(1).max(200),
  effectiveAt: z.iso.datetime().transform((text) => new Date(text)),
  description: z.string().trim().min(1).max(500),
  externalRef: z.string().trim().min(1).max(200).optional(),
  evidenceRef: z.string().trim().min(1).max(500).optional(),
  rateOverrides: z.array(rateOverride).optional(),
};

const openingCost = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("EXPLICIT"), functional: money }),
  z.strictObject({ kind: z.literal("ASSUMED_AT_MARKET") }),
]);

export const postCommandSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...common, type: z.literal("OPENING_BALANCE"), accountId, amount: money, cost: openingCost.optional() }),
  z.strictObject({ ...common, type: z.literal("INCOME"), assetAccountId: accountId, incomeLines: lines, deductionLines: lines.optional() }),
  z.strictObject({ ...common, type: z.literal("EXPENSE"), assetAccountId: accountId, lines }),
  z.strictObject({ ...common, type: z.literal("TRANSFER"), fromAccountId: accountId, toAccountId: accountId, amount: money, fee: fee.optional() }),
  z.strictObject({
    ...common,
    type: z.literal("CONVERSION"),
    fromAccountId: accountId,
    toAccountId: accountId,
    from: money,
    to: money,
    executedFunctional: money.optional(),
    fee: fee.optional(),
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

/**
 * What the operation records as its payload: the whole validated command except the idempotency key.
 * Two submissions with the same key are "the same request" exactly when their payloads are equal.
 */
export function commandPayload(command: PostCommand): Record<string, unknown> {
  const { idempotencyKey: _key, effectiveAt, ...rest } = command;
  void _key;
  return { ...rest, effectiveAt: effectiveAt.toISOString() };
}
