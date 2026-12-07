// Netlify Function core: give a pro a short-lived signed URL for one chore photo, with NO secret key (ADR 0002 §8c).
// Everything runs as the caller: the publishable key plus the caller's own access token. Storage policies govern
// createSignedUrl too, so the database decides. This needs one storage.objects SELECT policy that example 01's migration
// does not have yet: a pro may read a photo of a chore linked to them by an active jobs row. Without it the sign call fails.
// deps are injected so the logic is testable; in production they wrap supabase-js clients:
//   verifyUser(token)            -> the user guard of netlify/lib/auth (getClaims with the publishable key; app endpoints accept user or super_admin)
//   userClient(token)            -> createClient(URL, PUBLISHABLE_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } })
//   userStorage(token)           -> userClient(token).storage             (same client, Storage RLS applies)
export const SIGNED_URL_SECONDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PATH = /^household\/([0-9a-f-]{36})\/chore\/([0-9a-f-]{36})\/[A-Za-z0-9_-]{1,64}\.webp$/i;

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" },
});

export async function handleProPhotoUrl(req, deps) {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const claims = token ? await deps.verifyUser(token) : null;
  if (!claims?.sub) return json(401, { error: "sign_in_required" });

  let body;
  try { body = await req.json(); } catch { return json(400, { error: "bad_json" }); }
  const m = typeof body?.path === "string" ? PATH.exec(body.path) : null;
  if (!m || !UUID.test(m[1]) || !UUID.test(m[2])) return json(400, { error: "bad_path" });
  const choreId = m[2];

  // Ask the database as the user, so RLS decides: the jobs policy shows a pro only their own jobs,
  // and the chores policy only chores linked to them. The chore's household must match the path.
  // (This pre-check keeps the 404 uniform and the path honest; the Storage policy below is the real wall.)
  const db = deps.userClient(token);
  const { data: chore } = await db.from("chores").select("id, household_id").eq("id", choreId).maybeSingle();
  const { data: job } = await db.from("jobs").select("id").eq("chore_id", choreId).eq("pro_id", claims.sub).maybeSingle();
  if (!chore || !job || chore.household_id !== m[1]) return json(404, { error: "not_found" }); // don't reveal which

  // Signed as the caller: if the storage policy doesn't let this pro read the object, Storage refuses and no URL exists.
  const { data, error } = await deps.userStorage(token).from("chore-photos").createSignedUrl(body.path, SIGNED_URL_SECONDS);
  if (error?.statusCode === "404" || error?.code === "not_found") return json(404, { error: "not_found" });
  if (error || !data?.signedUrl) return json(502, { error: "storage_error" });
  return json(200, { url: data.signedUrl, expiresIn: SIGNED_URL_SECONDS });
}
