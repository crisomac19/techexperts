# Example 3: a data-flow spec that places every step

What good looks like: for one journey, say **which component does each step, with which credential**, and why it lives there. That way builders can't drift (for example, by uploading photos through a function and hitting the 6 MB payload limit). Journey: Ana completes "Clean gutters" with an after photo, and Jo gets a push.

| # | Step | Where it runs | Credential | Why here |
|---|---|---|---|---|
| 1 | Ana taps Complete, takes a photo (`<input type="file" accept="image/*" capture>`) | Browser, `site/app/` | none | Native camera, no permission prompt needed |
| 2 | Resize to max 2048 px, re-encode as WebP (strips EXIF and GPS) | Browser (canvas) | none | Privacy: location never leaves the phone; smaller upload |
| 3 | Upload to `chore-photos/household/{hid}/chore/{cid}/{uuid}.webp` | Browser → Supabase Storage | publishable key + Ana's session | The storage INSERT policy checks membership. The photo never passes through a function (6 MB limit, Base64 overhead) |
| 4 | Insert `chore_photos` row, update `chores.done = true` | Browser → Supabase (PostgREST) | publishable key + session | RLS (`WITH CHECK` membership) is the guard; no server code needed |
| 5 | If offline: steps 3 and 4 wait in the IndexedDB outbox; the service worker retries when back online | Browser + `/app/sw.js` | session (refreshed) | Offline-first for the garden and the garage |
| 6 | Supabase Database Webhook on `chores` update (confirm setup in the Supabase docs) → `POST /api/events/chore-done` | Supabase → Netlify Function | shared webhook secret (env var) | Fan-out needs the secret key and push keys, so it must be server-side |
| 7 | Look up the other household members' user IDs and preferences (quiet hours) | Netlify Function | Supabase secret key, scoped by the verified `household_id` | Crosses users, so RLS-as-Ana can't do it |
| 8 | Send push "Ana finished Clean gutters" to those external IDs (no photo, no address in the payload) | Netlify Function → OneSignal REST API | `ONESIGNAL_REST_API_KEY` | Minimal payload (privacy skill); the app fetches details after the tap |
| 9 | Jo taps the notification → `/app/chores/{cid}` → photo shown with a signed URL or an authorised download | Browser → Supabase | Jo's session | Same RLS as Ana; no public URLs |

Failure handling:
- Step 3 fails: keep the item in the outbox and show "Saved on this phone. Uploading when you're back online."
- Step 6 delivered twice: the function records `(chore_id, done_at)` with a unique key, so a duplicate does nothing.
- Step 8: OneSignal manages subscriptions and expired devices; the function only retries on network errors and `5xx`, with the same idempotency key.

Open questions (owner): does the push say who finished the chore? Does Jo need to "verify" it (photo-evidence flow, Wren's spec)? Owner and due date: orchestrator, before the G2 gate.

Why this is good: each row has one owner area, so the orchestrator can turn rows into task cards:
- steps 1, 2, 5 and 9 → `mobile-pwa-expert`;
- steps 3 and 4 → `data-auth-engineer` policies;
- steps 6 to 8 → `api-integration-expert` and `netlify-engineer`;
- the whole journey → `qa-engineer`.
Every credential is named, and none is a secret in the browser.
