// Invites without email (owner: data-auth-engineer). Spec: docs/api/data-job-board.md
// The plaintext code exists only in the return value of createInvite. The database keeps a hash.
import { assertClient, assertUuid, callRpc, run } from "./errors.mjs";

const ALPHABET = /^[0-9A-HJKMNP-TV-Z]{10}$/;

/** Same normalisation as the database: upper case, drop spaces and hyphens, O to 0, I and L to 1. Returns "" if not a valid code. */
export function normalizeInviteCode(input) {
  const n = String(input ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return ALPHABET.test(n) ? n : "";
}

/** "ABCDE-FGHJK" for display, or "" when the input is not a code. */
export function formatInviteCode(input) {
  const n = normalizeInviteCode(input);
  return n ? `${n.slice(0, 5)}-${n.slice(5)}` : "";
}

/** The join link. The code is in the URL fragment, which never reaches Netlify, logs or Referer. */
export function inviteLink(origin, code) {
  const c = formatInviteCode(code);
  if (!c) throw new TypeError("inviteLink: not a valid invite code");
  return `${String(origin).replace(/\/+$/, "")}/app/join/#code=${c}`;
}

/** Read a code from a location hash like "#code=ABCDE-FGHJK". Returns the display form or "". */
export function readInviteFromHash(hash) {
  const m = /(?:^#|&)code=([^&]*)/.exec(String(hash ?? ""));
  if (!m) return "";
  try {
    return formatInviteCode(decodeURIComponent(m[1]));
  } catch {
    return "";
  }
}

/**
 * Make a new invite (any member). It replaces the household's earlier live invite.
 * Errors: household_full, limit_reached (10 a day), not_found.
 * @returns {Promise<{ code: string, expiresAt: string }>} the plain code, shown once
 */
export async function createInvite(supabase, householdId) {
  assertClient(supabase, "createInvite");
  assertUuid(householdId, "createInvite", "householdId");
  const data = await callRpc(supabase, "create_invite", { p_household_id: householdId });
  const row = Array.isArray(data) ? data[0] : data;
  return { code: row.code, expiresAt: row.expires_at };
}

export async function revokeInvite(supabase, householdId) {
  assertClient(supabase, "revokeInvite");
  assertUuid(householdId, "revokeInvite", "householdId");
  await callRpc(supabase, "revoke_invite", { p_household_id: householdId });
}

/**
 * Invites of the household (no code, no hash): is there a live one, when does it expire.
 * @returns {Promise<{ id: string, createdAt: string, expiresAt: string, usedAt: string|null, revokedAt: string|null, live: boolean }[]>}
 */
export async function listInvites(supabase, householdId, now = Date.now()) {
  assertClient(supabase, "listInvites");
  assertUuid(householdId, "listInvites", "householdId");
  const rows = await run(
    supabase.from("household_invites").select("id, created_at, expires_at, used_at, revoked_at")
      .eq("household_id", householdId).order("created_at", { ascending: false }).limit(20));
  return (rows ?? []).map((r) => ({
    id: r.id, createdAt: r.created_at, expiresAt: r.expires_at, usedAt: r.used_at, revokedAt: r.revoked_at,
    live: !r.used_at && !r.revoked_at && Date.parse(r.expires_at) > now,
  }));
}

/**
 * Redeem a code. Returns an outcome instead of throwing for the expected failures:
 *   { ok: true, householdId, householdName }
 *   { ok: false, error: 'invalid_code' | 'too_many_attempts' | 'already_in_household' | 'household_full' | 'bad_input', retryAfterSeconds? }
 * Wrong, expired, used and revoked codes all give invalid_code on purpose. Throws DataError only for auth and network problems.
 * A code that is not even well formed is refused here without a request (and without using up one of the 5 tries).
 */
export async function redeemInvite(supabase, { code, displayName }) {
  assertClient(supabase, "redeemInvite");
  const normalized = normalizeInviteCode(code);
  if (!normalized) return { ok: false, error: "invalid_code" };
  const r = await callRpc(supabase, "redeem_invite", { p_code: normalized, p_display_name: displayName });
  if (r?.ok) return { ok: true, householdId: r.household_id, householdName: r.household_name };
  return { ok: false, error: r?.error ?? "invalid_code", ...(r?.retry_after_seconds ? { retryAfterSeconds: r.retry_after_seconds } : {}) };
}
