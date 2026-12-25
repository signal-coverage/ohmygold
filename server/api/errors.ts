import { TRPCError } from "@trpc/server";
import { ApplicationError } from "@/server/application/errors";
import { DomainError } from "@/server/domain";

/** Domain errors that mean "the input is malformed", as opposed to "the request is valid but the books refuse it". */
const MALFORMED_INPUT = new Set(["DECIMAL_INVALID", "AMOUNT_PRECISION", "QTY_INVALID", "RATE_INVALID", "OPERATION_INVALID"]);

/** A concurrency error carries the database's own text; the caller only needs to know a retry is the answer. */
const CONCURRENCY_MESSAGE = "El libro estaba ocupado. Inténtelo de nuevo.";

type Code = ConstructorParameters<typeof TRPCError>[0]["code"];

function codeOf(error: ApplicationError | DomainError): Code | undefined {
  switch (error.code) {
    case "VALIDATION":
      return "BAD_REQUEST";
    case "NOT_A_MEMBER":
    case "FORBIDDEN":
      return "FORBIDDEN";
    case "LEDGER_NOT_FOUND":
    case "OPERATION_NOT_FOUND":
    case "ACCOUNT_NOT_FOUND":
    case "CATEGORY_NOT_FOUND":
      return "NOT_FOUND";
    case "IDEMPOTENCY_CONFLICT":
    case "CONCURRENCY":
      return "CONFLICT";
    case "STORE_INVARIANT":
    case "STORE_CONSTRAINT":
      return undefined; // a bug, corrupt data or a database rule: its message is the database's, never the caller's to read
    default:
      return error instanceof DomainError && MALFORMED_INPUT.has(error.code) ? "BAD_REQUEST" : "UNPROCESSABLE_CONTENT";
  }
}

/**
 * The only door between this app's errors and the wire. Application and domain errors keep their message (it is written
 * for people) and become the matching tRPC code; anything else becomes a generic 500 and the original goes to `log`,
 * never to the client.
 */
export function toTrpcError(error: unknown, log: (error: unknown) => void = console.error): TRPCError {
  if (error instanceof TRPCError) return error;
  if (error instanceof ApplicationError || error instanceof DomainError) {
    const code = codeOf(error);
    if (code !== undefined) return new TRPCError({ code, message: error.code === "CONCURRENCY" ? CONCURRENCY_MESSAGE : error.message, cause: error });
  }
  log(error);
  return new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Algo salió mal. Inténtelo de nuevo y avísenos si sigue pasando." });
}
