// Error mapping for the job-board data layer (owner: data-auth-engineer).
// Every database error carries a fixed machine code in its message (docs/api/data-job-board.md, "Errors").
// Screens switch on `error.code`; they never show `error.message` or the original database error to people.

export const ERROR_CODES = Object.freeze([
  "not_authenticated", // no session: send the person to log in
  "not_found",         // missing, or not in your household (the same answer on purpose)
  "not_allowed",       // you are in the household, but this action is not yours to take
  "bad_state",         // the job is no longer in a state that allows this (someone else acted first): refresh
  "bad_input",         // a value the database refused
  "photo_missing",     // the after photo is not in Storage, or is not yours, or is for another job
  "limit_reached",     // 10 photos, 500 active jobs, 10 invites a day
  "already_in_household",
  "household_full",
  "not_deployed",      // the v2 migrations have not been run on this project yet
  "network_error",     // offline or unreachable: the app is read-only offline
  "request_failed",    // anything else
]);

export class DataError extends Error {
  /** @param {string} code one of ERROR_CODES  @param {{ cause?: unknown, sqlstate?: string }} [extra] */
  constructor(code, extra = {}) {
    super(code);
    this.name = "DataError";
    this.code = code;
    if (extra.sqlstate) this.sqlstate = extra.sqlstate;
    if (extra.cause !== undefined) this.cause = extra.cause;
  }
}

const KNOWN = new Set(ERROR_CODES);

/**
 * Turn whatever supabase-js (PostgREST, Storage or fetch) gave us into a DataError.
 * @param {any} error
 * @returns {DataError}
 */
export function toDataError(error) {
  if (error instanceof DataError) return error;
  const message = typeof error?.message === "string" ? error.message : "";
  const sqlstate = typeof error?.code === "string" ? error.code : undefined;
  if (KNOWN.has(message) && message !== "network_error" && message !== "not_deployed") return new DataError(message, { cause: error, sqlstate });
  if (sqlstate === "PGRST202" || sqlstate === "42P01" || sqlstate === "PGRST205") return new DataError("not_deployed", { cause: error, sqlstate });
  if (sqlstate === "28000" || sqlstate === "PGRST301" || error?.status === 401) return new DataError("not_authenticated", { cause: error, sqlstate });
  if (sqlstate === "42501" || /row-level security|permission denied/i.test(message)) return new DataError("not_allowed", { cause: error, sqlstate });
  if (sqlstate === "22023" || sqlstate === "23514") return new DataError("bad_input", { cause: error, sqlstate });
  if (/failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(message) || error?.name === "TypeError") {
    return new DataError("network_error", { cause: error, sqlstate });
  }
  // Storage: 403 policy refusal, 409 the path already exists, 413 too large.
  const status = Number(error?.statusCode ?? error?.status);
  if (status === 403) return new DataError("not_allowed", { cause: error });
  if (status === 409 || status === 413 || status === 415) return new DataError("bad_input", { cause: error });
  if (status === 404) return new DataError("not_found", { cause: error });
  return new DataError("request_failed", { cause: error, sqlstate });
}

/** Throw a DataError if the supabase-js result has an error; otherwise return its data. */
export function unwrap({ data, error }) {
  if (error) throw toDataError(error);
  return data;
}

export function assertClient(supabase, who) {
  if (!supabase || typeof supabase.from !== "function") throw new TypeError(`${who}: a supabase client is required`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function assertUuid(value, who, name) {
  if (typeof value !== "string" || !UUID.test(value)) throw new TypeError(`${who}: ${name} must be a lower-case uuid`);
}

/** Call an RPC and unwrap it. Network failures become DataError("network_error"). */
export async function callRpc(supabase, fn, args) {
  try {
    return unwrap(await supabase.rpc(fn, args));
  } catch (e) {
    throw toDataError(e);
  }
}

/** Await a query builder and unwrap it, mapping thrown fetch errors too. */
export async function run(builder) {
  try {
    return unwrap(await builder);
  } catch (e) {
    throw toDataError(e);
  }
}
