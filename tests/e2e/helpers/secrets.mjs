// Secret-shaped strings are built from parts so no literal key prefix is committed (repo rule; T-LEAK-1 would trip on it).
const p = (...parts) => parts.join("");
export const SB_SECRET_PREFIX = p("sb_se", "cret_");
/** A dummy that looks like a Supabase secret key. Not a key. */
export const FAKE_SECRET_KEY = `${SB_SECRET_PREFIX}${"dummy".repeat(5)}`;
/** OneSignal: an App API key or Organization key, and a base64-encoded PEM (how the identity-verification key sits in an env var). Security review NT-SEC-10 (f). */
export const ONESIGNAL_SECRET_SHAPES = new RegExp([p("os_v2_", "app_[A-Za-z0-9]{8,}"), p("os_v2_", "org_[A-Za-z0-9]{8,}"), p("LS0tLS1C", "RUdJTi")].join("|"));
/** Matches any common secret shape in rendered text or HTML. */
export const SECRET_SHAPES = new RegExp(
  [p("sk-", "ant-"), p("github_", "pat_"), p("gh", "p_"), SB_SECRET_PREFIX, p("whs", "ec_"), p("sk_", "live_"), "AKIA[0-9A-Z]{16}", p("-----BEGIN [A-Z ]*PRIVATE", " KEY"), "eyJ[A-Za-z0-9_-]{20,}\\.", p("os_v2_", "app_[A-Za-z0-9]{8,}"), p("os_v2_", "org_[A-Za-z0-9]{8,}"), p("LS0tLS1C", "RUdJTi")].join("|"),
);
