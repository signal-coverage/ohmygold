import type { z } from "zod";
import { ValidationError } from "@/server/application/errors";
import type { Clock, Ids, UnitOfWork } from "@/server/application/ports";

/** What every use case needs from the outside world. */
export interface UseCaseDeps {
  uow: UnitOfWork;
  clock: Clock;
  ids: Ids;
}

/** Validates untrusted input. Throws a `ValidationError` listing every problem as `path: message`. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new ValidationError(result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`));
}
