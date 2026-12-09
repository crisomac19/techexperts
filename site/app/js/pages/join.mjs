// F4 Invite landing (flow spec 5.3). join-carry.js has already moved the code from the address bar into sessionStorage (hl.carry.invite).
// Signed in: on to the join form (start page, ?join=1). Signed out: log in or create an account first; the code waits in sessionStorage.
// This page names no household and no inviter (there is no preview call: it would be a code oracle).
import { boot } from "../core/boot.mjs";
import { enterScreen } from "../core/dom.mjs";
import { watchConnection } from "../core/connection.mjs";

const $ = (s) => document.querySelector(s);
const auth = await boot();
if (auth) {
  watchConnection({ offlineText: "You're offline. Connect and try again." });
  if (await auth.isSignedIn()) location.replace("/app/start/?join=1");
  else {
    let has = false;
    try { has = !!sessionStorage.getItem("hl.carry.invite"); } catch { /* blocked: treated as no code */ }
    $("#join-title").textContent = has ? "You've been invited to join a household" : "This link is missing its code.";
    $("#join-lede").textContent = has ? "Log in or create an account to accept. If you're asked to confirm your email, open this link again afterwards." : "Use Join a household and type the code instead.";
    $("#join-actions").hidden = false;
    if (!has) $("#join-nocode").hidden = false;
    enterScreen("Join a household");
  }
}
