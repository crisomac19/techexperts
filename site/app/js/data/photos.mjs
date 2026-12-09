// Job photos (owner: data-auth-engineer). Spec: docs/api/data-job-board.md
// Private bucket `chore-photos`. Members view photos with download() and an object URL: no signed URLs, so the Supabase
// host is not needed in img-src (blob: is). Clients cannot delete or overwrite photos in v2.
// The browser must already have re-encoded the picture (long edge <= 1600 px, WebP or JPEG), which also drops EXIF.
import { DataError, assertClient, assertUuid, callRpc, run, toDataError } from "./errors.mjs";

export const BUCKET = "chore-photos";
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const EXT = { "image/webp": "webp", "image/jpeg": "jpg" };
const PATH = /^household\/[0-9a-f-]{36}\/chore\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|jpg)$/;

/** household/{householdId}/chore/{choreId}/{uuid}.webp|.jpg. The extension follows the real type. */
export function buildPhotoPath(householdId, choreId, mimeType, uuid = globalThis.crypto.randomUUID()) {
  assertUuid(householdId, "buildPhotoPath", "householdId");
  assertUuid(choreId, "buildPhotoPath", "choreId");
  const ext = EXT[mimeType];
  if (!ext) throw new DataError("bad_input");
  return `household/${householdId}/chore/${choreId}/${uuid}.${ext}`;
}

export const isPhotoPath = (p) => typeof p === "string" && PATH.test(p);

/**
 * Upload one already-resized photo. Create the chore first (the storage policy needs it to exist and be active).
 * Errors: bad_input (type or size), not_allowed (not your household, or the job is finished), network_error.
 * @param {{ householdId: string, choreId: string, blob: Blob }} p
 * @returns {Promise<string>} the storage path to pass to addChorePhoto or completeChore
 */
export async function uploadChorePhoto(supabase, { householdId, choreId, blob }) {
  assertClient(supabase, "uploadChorePhoto");
  if (!blob || typeof blob.size !== "number" || !EXT[blob.type]) throw new DataError("bad_input");
  if (blob.size === 0 || blob.size > MAX_PHOTO_BYTES) throw new DataError("bad_input");
  const path = buildPhotoPath(householdId, choreId, blob.type);
  try {
    const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false });
    if (error) throw toDataError(error);
  } catch (e) {
    throw toDataError(e);
  }
  return path;
}

/** Register an uploaded before or progress photo on a job. A retry with the same path returns the same photo id. */
export async function addChorePhoto(supabase, { choreId, kind, path }) {
  assertClient(supabase, "addChorePhoto");
  assertUuid(choreId, "addChorePhoto", "choreId");
  if (kind !== "before" && kind !== "progress") throw new DataError("bad_input");
  return callRpc(supabase, "add_chore_photo", { p_id: choreId, p_kind: kind, p_photo_path: path });
}

/** Upload and register a before or progress photo in one call. */
export async function attachPhoto(supabase, { householdId, choreId, kind, blob }) {
  const path = await uploadChorePhoto(supabase, { householdId, choreId, blob });
  const id = await addChorePhoto(supabase, { choreId, kind, path });
  return { id, path };
}

/** Photo rows of a job, oldest first (kind: before, after or progress). */
export async function listChorePhotos(supabase, choreId) {
  assertClient(supabase, "listChorePhotos");
  assertUuid(choreId, "listChorePhotos", "choreId");
  return (await run(
    supabase.from("chore_photos").select("id, kind, storage_path, uploaded_by, created_at").eq("chore_id", choreId).order("created_at"))) ?? [];
}

/** Download a photo with the member's own session. Returns a Blob. */
export async function downloadPhoto(supabase, path) {
  assertClient(supabase, "downloadPhoto");
  if (!isPhotoPath(path)) throw new DataError("bad_input");
  try {
    const { data, error } = await supabase.storage.from(BUCKET).download(path);
    if (error) throw toDataError(error);
    // JB-P2-2: hosted Storage does not sniff content, so refuse anything that is not what we uploaded (webp or jpeg).
    if (!data || !EXT[data.type]) throw new DataError("bad_input");
    return data;
  } catch (e) {
    throw toDataError(e);
  }
}

/**
 * A small loader for the detail screen: downloads once per path, hands out object URLs, and revokes them all on close.
 * Pass `url` ({ createObjectURL, revokeObjectURL }) to test without a browser.
 */
export function createPhotoLoader(supabase, url = globalThis.URL) {
  const cache = new Map();
  return {
    /** @returns {Promise<string>} a blob: URL for an <img src> */
    async load(path) {
      if (!cache.has(path)) cache.set(path, downloadPhoto(supabase, path).then((b) => url.createObjectURL(b)));
      try {
        return await cache.get(path);
      } catch (e) {
        cache.delete(path);
        throw e;
      }
    },
    /** Revoke every object URL. Call when the screen closes and on sign-out. */
    async revokeAll() {
      const pending = [...cache.values()];
      cache.clear();
      for (const p of pending) {
        try { url.revokeObjectURL(await p); } catch { /* a failed download has nothing to revoke */ }
      }
    },
  };
}
