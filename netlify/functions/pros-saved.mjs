// POST /api/pros/saved (ADR 0006): Place Details for the pro saved on a job. Spec: docs/api/pros.md.
// User route: requireUser. The place ID comes from the pro_details_begin RPC (membership, a pro is saved, quota), never from the body.
import { requireUser } from "../lib/auth/index.mjs";
import { getPlaceDetails } from "../lib/places.mjs";
import { handleProsRequest, validateSavedInput, placeIdOk } from "../lib/pros-common.mjs";

const handler = (req, ctx) => handleProsRequest(req, ctx, {
  fn: "pros-saved",
  validate: validateSavedInput,
  rpc: "pro_details_begin",
  resultKey: "place_id",
  okValue: placeIdOk,
  google: ({ apiKey, value }) => getPlaceDetails({ apiKey, placeId: value }),
  respond: (pro) => ({ body: { pro }, count: 1 }),
});

export default requireUser(handler);

export const config = { path: "/api/pros/saved" };
