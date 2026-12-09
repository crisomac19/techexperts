// Status and band chips (Sable's .chip). Always an icon and words; the colour only adds emphasis.
import { h, icon } from "../core/dom.mjs";
import { STATUS_LABEL, BAND_LABEL } from "../lib/copy.mjs";

const STATUS_ICON = { open: "hand-raised", assigned: "hand-raised", in_progress: "play-circle", done: "check-circle", verified: "check-badge", reopened: "arrow-uturn-left", needs_pro: "wrench-screwdriver", cancelled: "x-circle" };
const BAND_ICON = { urgent: "exclamation-triangle", soon: "clock" };

export const statusChip = (status) => h("span", { class: "chip", dataset: { status } }, icon(STATUS_ICON[status] ?? "hand-raised"), STATUS_LABEL[status] ?? "Open");
export const bandChip = (band) => (BAND_LABEL[band] ? h("span", { class: "chip", dataset: { band, testid: "urgency-tag" } }, icon(BAND_ICON[band]), BAND_LABEL[band]) : null);
