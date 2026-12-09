// POST /api/pros/search (ADR 0006): Google Places Text Search for the job's trade and the household's ZIP. Spec: docs/api/pros.md.
// User route: requireUser. The ZIP comes from the pro_search_begin RPC (membership, Needs a pro, quota), never from the body.
import { requireUser } from "../lib/auth/index.mjs";
import { searchText } from "../lib/places.mjs";
import { handleProsRequest, validateSearchInput, zipOk } from "../lib/pros-common.mjs";

const handler = (req, ctx) => handleProsRequest(req, ctx, {
  fn: "pros-search",
  validate: validateSearchInput,
  rpc: "pro_search_begin",
  resultKey: "zip",
  okValue: zipOk,
  google: ({ apiKey, value, input }) => searchText({ apiKey, trade: input.trade, zip: value, details: input.details }),
  respond: (results) => ({ body: { results }, count: results.length }),
});

export default requireUser(handler);

// No config.rateLimit: both Free-plan rate-limit rules are used (ADR 0006). Limits live in the RPC (10 per user per hour, 30 per household per day).
export const config = { path: "/api/pros/search" };
