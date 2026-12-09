// Photo preparation in the browser (ADR 0005 section 6): decode (EXIF orientation applied), scale to at most 1600 px on the long edge,
// re-encode as WebP, or JPEG where the browser can't encode WebP (iOS Safari returns PNG). Re-encoding from pixels drops all EXIF, GPS included.
// The original file is never uploaded. Also owns the object URLs for photos shown on the detail screen.
export const MAX_EDGE = 1600;
const MAX_BYTES = 3 * 1024 * 1024; // the bucket's limit

async function decode(file) {
  if (typeof createImageBitmap === "function") {
    try { const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); return { src: bmp, w: bmp.width, h: bmp.height, done: () => bmp.close?.() }; } catch { /* fall through */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.decoding = "async"; img.src = url; await img.decode();
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, done: () => {} };
  } finally { URL.revokeObjectURL(url); }
}
const toBlob = (canvas, type, q) => new Promise((res) => canvas.toBlob(res, type, q));

/** @returns {Promise<{blob: Blob, ext: "webp"|"jpg", width: number, height: number}>} Throws Error("prepare_failed"). */
export async function preparePhoto(file) {
  if (!file || !/^image\//.test(file.type || "image/")) throw new Error("prepare_failed");
  let d;
  try { d = await decode(file); } catch { throw new Error("prepare_failed"); }
  try {
    if (!d.w || !d.h) throw new Error("prepare_failed");
    let scale = Math.min(1, MAX_EDGE / Math.max(d.w, d.h));
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const w = Math.max(1, Math.round(d.w * scale)), h = Math.max(1, Math.round(d.h * scale));
      const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
      canvas.getContext("2d").drawImage(d.src, 0, 0, w, h);
      let blob = await toBlob(canvas, "image/webp", 0.8), ext = "webp";
      if (!blob || blob.type !== "image/webp") { blob = await toBlob(canvas, "image/jpeg", 0.82); ext = "jpg"; } // iOS: the canvas ignores webp
      if (blob && blob.size > 0 && blob.size <= MAX_BYTES) return { blob, ext, width: w, height: h };
      scale *= 0.7; // still too big: try smaller
    }
  } finally { d.done(); }
  throw new Error("prepare_failed");
}

// Object URLs for downloaded photos: tracked so they can all be revoked when the screen goes away.
const urls = new Set();
export const objectUrl = (blob) => { const u = URL.createObjectURL(blob); urls.add(u); return u; };
export const revoke = (u) => { if (urls.delete(u)) URL.revokeObjectURL(u); };
export const revokeAll = () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear(); };
if (typeof window !== "undefined") window.addEventListener("pagehide", revokeAll);
