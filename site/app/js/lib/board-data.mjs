// The job board's data calls, as the screens use them. Adapter over Ada's data layer (site/app/js/data/, docs/api/data-job-board.md):
// it keeps the database's snake_case row shapes on screen and throws her DataError (codes in js/data/errors.mjs ERROR_CODES).
// If her shapes change, change this file only.
import * as D from "../data/index.mjs";

export { DataError } from "../data/index.mjs";

// ---- reads
export async function getMyHousehold(sb) {
  const r = await D.getMyHousehold(sb);
  return r && { household_id: r.householdId, name: r.name, timezone: r.timezone, my_role: r.myRole, my_display_name: r.myDisplayName, member_count: r.memberCount, has_chores: r.hasChores, zip: r.zip ?? null };
}
export async function listMembers(sb, householdId) {
  return (await D.listMembers(sb, householdId)).map((m) => ({ household_id: householdId, user_id: m.userId, display_name: m.displayName, role: m.role }));
}
/** Active jobs and Done jobs (waiting to be checked), plus Checked jobs; the screen keeps only the last 30 days of Checked ones. */
export async function listBoard(sb, householdId) {
  const [live, checked] = await Promise.all([
    D.listBoard(sb, householdId, { statuses: [...D.ACTIVE_STATUSES, "done"], limit: 500 }),
    D.listBoard(sb, householdId, { statuses: ["verified"], limit: 200 }),
  ]);
  return [...live, ...checked];
}
export const getJob = (sb, id) => D.getChore(sb, id);
export async function jobEvents(sb, id) { return (await D.listEvents(sb, id)).reverse(); } // newest first
export const jobPhotos = (sb, id) => D.listChorePhotos(sb, id);
export const fairShare = async (sb, householdId) => (await D.getFairShare(sb, householdId)).map((r) => ({ user_id: r.userId, display_name: r.displayName, completed_30d: r.completed30d }));
export async function liveInvite(sb, householdId) {
  const live = (await D.listInvites(sb, householdId)).find((i) => i.live);
  return live ? { id: live.id, created_at: live.createdAt, expires_at: live.expiresAt } : null;
}

// ---- household and invites
export const createHousehold = (sb, { name, displayName, timezone }) => D.createHousehold(sb, { name, displayName, timezone });
export const setDisplayName = (sb, householdId, name) => D.setDisplayName(sb, { householdId, name });
export const createInvite = (sb, householdId) => D.createInvite(sb, householdId);
export const revokeInvite = (sb, householdId) => D.revokeInvite(sb, householdId);
/** { ok: true, householdId, householdName } or { ok: false, error, retryAfterSeconds? } */
export const redeemInvite = (sb, code, displayName) => D.redeemInvite(sb, { code, displayName });
export const leaveHousehold = (sb, householdId) => D.leaveHousehold(sb, householdId);
export const inviteLink = (origin, code) => D.inviteLink(origin, code);
export const formatInviteCode = (c) => D.formatInviteCode(c);
export const normalizeInviteCode = (c) => D.normalizeInviteCode(c);

// ---- jobs (one RPC per action)
export const createJob = (sb, j) => D.createChore(sb, j.householdId, { id: j.id, title: j.title, notes: j.notes || null, room: j.room || null, category: j.category, severity: j.severity, dueOn: j.dueOn || null, repeatUnit: j.repeatUnit || null, repeatEvery: j.repeatEvery || null, assigneeId: j.assigneeId || null });
export const updateJob = (sb, j) => D.updateChore(sb, j.id, { title: j.title, notes: j.notes || null, room: j.room || null, category: j.category, severity: j.severity, dueOn: j.dueOn || null, repeatUnit: j.repeatUnit || null, repeatEvery: j.repeatEvery || null });
export const claimJob = (sb, id) => D.claimChore(sb, id);
export const assignJob = (sb, id, userId) => D.assignChore(sb, id, userId ?? null);
export const startJob = (sb, id) => D.startChore(sb, id);
export const completeJob = (sb, id, photoPath, note) => D.completeChore(sb, id, { photoPath, note: note || null });
export const verifyJob = (sb, id) => D.verifyChore(sb, id);
export const reopenJob = (sb, id, reason) => D.reopenChore(sb, id, reason);
export const needsPro = (sb, id) => D.markNeedsPro(sb, id);
export const removeJob = (sb, id) => D.cancelChore(sb, id); // "cancelled" in the database, "Removed" on screen
export const newJobId = () => D.newChoreId();

// ---- photos
export const uploadPhoto = (sb, { householdId, choreId, blob }) => D.uploadChorePhoto(sb, { householdId, choreId, blob });
export const addPhotoRow = (sb, choreId, kind, path) => D.addChorePhoto(sb, { choreId, kind, path });
export const createPhotoLoader = (sb) => D.createPhotoLoader(sb);

// ---- find pros nearby (docs/api/data-pros.md). Place IDs only: names, phones and ratings come from /api/pros/* and are never stored.
const proRow = (r) => ({ placeId: r.placeId, savedBy: r.savedBy, savedAt: r.savedAt });
/** { [choreId]: { placeId, savedBy, savedAt } } for the "Pro saved" marks. */
export async function listPros(sb, householdId) { return Object.fromEntries((await D.listChorePros(sb, householdId)).map((r) => [r.choreId, proRow(r)])); }
export async function getPro(sb, choreId) { const r = await D.getChorePro(sb, choreId); return r ? proRow(r) : null; }
export const savePro = (sb, choreId, placeId) => D.saveChorePro(sb, { choreId, placeId });
export const removePro = (sb, choreId) => D.removeChorePro(sb, choreId);
export const setZip = (sb, householdId, zip) => D.setHouseholdZip(sb, { householdId, zip });
