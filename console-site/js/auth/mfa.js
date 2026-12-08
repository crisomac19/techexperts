// TOTP only (A5). Used by the console for enrolment (before the owner promotes the account, A10), the aal1 -> aal2 challenge, and Approve's fresh step-up (A8).
// Every function takes the Supabase client. Nothing here shows or logs a code, a secret or a token; the caller renders the QR and the setup key.
const GENERIC = "That code didn't work. Check the code and try again.";

export async function assurance({ supabase }) {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return { status: "failed" };
  return { status: "ok", currentLevel: data.currentLevel, nextLevel: data.nextLevel };
}

export async function verifiedTotpFactor({ supabase }) {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) return { status: "failed" };
  const f = (data?.totp ?? []).find((x) => x.status === "verified"); // listFactors().totp holds only verified factors
  return f ? { status: "ok", factorId: f.id } : { status: "none" };
}

// The page's route after sign-in: aal2 -> "ready"; a verified factor but aal1 -> "challenge" (not an error, A6); no factor -> "enrol".
export async function nextMfaStep({ supabase }) {
  const a = await assurance({ supabase });
  if (a.status !== "ok") return { status: "failed" };
  if (a.currentLevel === "aal2") return { status: "ready" };
  if (a.nextLevel === "aal2") return { status: "challenge" };
  return { status: "enrol" };
}

// Returns what the page must show once: the QR (an SVG data URI, allowed by img-src 'self' data:), the setup key and the factor id.
// Abandoned unverified factors are removed first, or a second enrolment can fail on the same friendly name.
export async function enrolTotp({ supabase, friendlyName = "Hearthlist console" }) {
  const { data: list } = await supabase.auth.mfa.listFactors();
  for (const f of list?.all ?? []) if (f.factor_type === "totp" && f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName });
  if (error || !data?.totp) return { status: "failed" };
  return { status: "ok", factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

// challenge + verify. Works for the first enrolment, the sign-in challenge and Approve's fresh step-up: each call produces a new
// verification, after which the library holds a new session (aal2, fresh totp entry in amr). Send getAccessToken() on the next request.
export async function challengeAndVerify({ supabase, factorId, code }) {
  const c = String(code ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(c)) return { status: "invalid_code", message: GENERIC };
  const { data: ch, error: chErr } = await supabase.auth.mfa.challenge({ factorId });
  if (chErr || !ch?.id) return { status: "failed", message: GENERIC };
  const { error } = await supabase.auth.mfa.verify({ factorId, challengeId: ch.id, code: c });
  return error ? { status: "failed", message: GENERIC } : { status: "verified" };
}

// Fresh step-up for Approve: look up the verified factor, then challenge + verify, then hand back the new access token.
export async function stepUp({ supabase, code }) {
  const f = await verifiedTotpFactor({ supabase });
  if (f.status !== "ok") return { status: "failed", message: GENERIC };
  const v = await challengeAndVerify({ supabase, factorId: f.factorId, code });
  if (v.status !== "verified") return v;
  const { data } = await supabase.auth.getSession(); // transport only; the server proves everything
  return data?.session?.access_token ? { status: "verified", accessToken: data.session.access_token } : { status: "failed", message: GENERIC };
}
