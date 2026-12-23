/** The API answers these for a ledger that is missing, foreign or malformed; telling them apart would leak which ids exist. */
export const UNREACHABLE_CODES: ReadonlySet<string> = new Set(["FORBIDDEN", "NOT_FOUND", "BAD_REQUEST"]);
export const UNREACHABLE_MESSAGE = "Este libro no existe o usted no es miembro. Elija otro.";
