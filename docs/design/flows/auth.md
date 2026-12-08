# Flow spec: Log in, sign up and roles

Owner: Wren (UX). Status: draft for review, revised 2026-12-07 (wave 3) to match the owner's decisions of the same day (canonical auth URLs, console layout) and Vera's answers to Q9 to Q18 (`docs/security/auth-and-console-review.md` §17). Design only: nothing here is built or live.
Format: `ux-flows` skill. Sources: `docs/hearthlist-product-document.md` (voice, tokens), `docs/decisions.md`, `docs/02-pwa-installability.md`, `docs/04-agent-console.md`, `docs/security/auth-and-console-review.md` (Vera, A1 to A51 and §17), `docs/adr/0002-supabase-auth-and-roles.md`, the HIG notes in `knowledge/ux-designer-apple-hig/docs/`, WCAG 2.2.

Addresses: `<main-host>` is the app's site. `<console-host>` is the console's own `*.netlify.app` site (the owner names it when she creates it). Every path ends with a slash, because redirect addresses are matched exactly.

Pre-launch rule (content-integrity, `hearthlist-product`): the landing page, the product document and `netlify/lib/system-prompt.mjs` must not say people can log in until the app is live. This spec adds nothing to the landing page today.

## 1. Goal

Jessica, at 11 p.m., one hand, gets into the app in as few taps as possible, never feels blamed when something fails, and never loses what she was typing. Her partner gets exactly the same flow: neither person is "the account owner" at the login level. Only the owner's dedicated admin account (role `super_admin`) can use the Agents page. It lives on its own origin, behind a password and a 6-digit code, and nothing in the app points to it (section 11).

Words used everywhere: **Log in**, **Log out**, **Create account** (not "Sign in", "Sign up", "Register"). Same word for the same thing on every screen (HIG Writing).

## 2. Where login sits

| Area | Path | Who can open it | What happens otherwise |
|---|---|---|---|
| Landing page | `/` | Everyone | Never gated. No Supabase code, no auth state. When the app is live: a text link **Log in** in the nav beside the primary CTA, and the CTA goes to `/app/signup/`. |
| Auth screens | `/app/login/`, `/app/signup/`, `/app/forgot/`, `/app/reset/`, `/app/auth/callback/` | Everyone | Signed-in people who open `/app/login/` or `/app/signup/` go straight to `/app/`. |
| The app | `/app/*` | Signed-in users | Signed out: `/app/login/?next=<path>`. `next` must be a same-origin path under `/app/` (no open redirect). |
| Agent Console (Agents page) | Not on this site. Own site `https://<console-host>`: `/`, `/login/`, `/forgot/`, `/reset/` (section 11) | `profiles.role = super_admin` only, after a 6-digit code | Any console address on this site, and anyone not allowed, get the generic "This page isn't available" screen (section 11.9). |

Two app pages take returns from outside: `/app/auth/callback/` (the Google return `?code=` and email confirmation `?token_hash=…&type=email`) and `/app/reset/` (the reset link `?token_hash=…&type=recovery`, then the new-password form S6). There is no `/app/auth/confirm` and no separate update-password page.

Why auth lives under `/app/`: the installed app's scope is `/app/`, so login, reset and the confirmation page stay inside it. Only the Google redirect and email links leave the scope (section 13).

Roles at login level: `profiles.role` is a platform role (`user`, `super_admin`). It is never shown to users, never confused with household roles, and there is no "admin" badge anywhere. The app has no link, row or hint that leads to the console: the owner reaches it by a bookmark (section 11.1).

## 3. Screen inventory and states

Auth screens have no tab bar and no navigation bar (nothing to navigate to yet). Signed-in screens keep the five tabs (Home, Jobs, Add, Pros, Profile); no tab is ever hidden or disabled (HIG Tab bars).

State columns follow the spec format. "n/a" says why.

| Screen | Empty (first view) | Loading | Error | Offline | Permission denied | Success |
|---|---|---|---|---|---|---|
| S1 Create account | Blank form, Google button above it | Button says "Creating account…"; second tap ignored | Field and form errors (section 5) | Banner, form stays filled | n/a (no permission needed) | S2 Check your email |
| S2 Check your email | Shown only after S1 | "Sending again…" on Resend | Resend fails: "Couldn't send. Try again in a moment." | "You're offline. Connect to send it again." | n/a | "Sent again." |
| S3 Email confirmed (callback) | n/a | Skeleton + "Confirming your email…" | Expired or used link | Banner, retry on reconnect | n/a | Straight into the app (no success screen); only the expired-link error uses S3 |
| S4 Log in | Blank form | Button says "Logging in…" | Credentials, rate limit, server | Banner; button stays tappable and explains | Browser blocks storage: see section 5 | `/app/` or `next` |
| S5 Forgot password | Blank form | "Sending…" | Only format errors and rate limit (never "no such account") | Banner | n/a | Same message for every address |
| S6 Set new password | Empty field | Skeleton while the link is checked, then "Saving…" | Expired link, too short, same as current | Banner | n/a | Logged in, to `/app/` |
| S7 Google hand-off | n/a | "Opening Google…", then "Logging you in…" | Failed (section 10) | Banner before leaving the app | Cancelled or denied at Google: gentle note | `/app/` or first run |
| S8 Logged out (expired) | n/a | as S4 | as S4 | Offline is **not** logged out | n/a | Back where she was, draft restored |
| S9 Not available | n/a | n/a | It is the error screen | Same | It is the "not allowed" screen, worded as "not available" | n/a |

The console's own screens (C1 to C6) are in section 11.3.

Offline rule: being offline never logs anyone out. If a session is cached, the app opens and works from cache; the outbox waits (see section 9).

## 4. Wireframes

```
S4 LOG IN                              S1 CREATE ACCOUNT
+-----------------------------+        +-----------------------------+
|  Hearthlist (logo)          |        |  Hearthlist (logo)          |
|  Welcome back               |  h1    |  Create your account        |  h1
|  Log in to your Hearthlist  |        |  Use Google, or an email    |
|                             |        |  and a password.            |
|  [G  Continue with Google ] |  44+   |  [G  Continue with Google ] |
|  ---------- or ----------   |        |  ---------- or ----------   |
|  Email                      |        |  Email                      |
|  [ name@example.com      ]  |        |  [                       ]  |
|  Password                   |        |  Password                   |
|  [ ************  ] [Show]   |        |  [              ] [Show]    |
|  Forgot password?           |        |  Use at least 12 characters.|
|  [        Log in          ] |        |  A password manager works.  |
|  New here? Create account   |        |  [    Create account      ] |
|  Help: hello@[HELP EMAIL]   |        |  Already here? Log in       |
+-----------------------------+        |  By continuing you agree to |
                                       |  [TERMS LINK] and           |
S2 CHECK YOUR EMAIL                    |  [PRIVACY LINK].            |
+-----------------------------+        +-----------------------------+
|  Check your email           |
|  We sent a link to          |        S6 SET NEW PASSWORD
|  {email}. Open it to        |        +-----------------------------+
|  finish creating your       |        |  Set a new password         |
|  account.                   |        |  New password               |
|  Nothing there? Check spam. |        |  [              ] [Show]    |
|  [  Resend email  ]         |        |  Use at least 12 characters.|
|  Use a different email      |        |  [   Save password    ]     |
+-----------------------------+        +-----------------------------+
```

Help sits in the same place on every auth screen (WCAG 3.2.6): last line of the page, "Need help? Email [HELP EMAIL]". The address is a placeholder until the owner supplies one.

## 5. Fields, buttons and copy

### Fields

| Field | Label (visible, above) | Attributes | Hint (below, linked with `aria-describedby`) |
|---|---|---|---|
| Email (S1, S4, S5) | Email | `type="email"` `autocomplete="email"` `inputmode="email"` `autocapitalize="none"` `autocorrect="off"` `spellcheck="false"` `enterkeyhint="next"` | none |
| Password, log in | Password | `type="password"` `autocomplete="current-password"` `enterkeyhint="go"` | none |
| Password, create / reset | Password / New password | `type="password"` `autocomplete="new-password"` `enterkeyhint="go"` | "Use at least 12 characters." and on S1 "A password manager works here." |
| Show password | Button next to the field, label "Show password" | `aria-pressed` toggles; field switches between `password` and `text`; it never re-hides on its own | none |

- Password rules (Vera A39, D10): minimum **12** characters, no maximum below 64, **no** forced symbols or mixed case (length plus the leaked-password check beats composition rules). Paste is never blocked. Name `email`/`password` on inputs so password managers recognise the form.
- No confirm-password field: Show password replaces it and halves the typing (WCAG 3.3.8 spirit; less effort at 11 p.m.).
- Bot protection is coming before public launch (Vera §9, D10). It must not ask for a puzzle, image choice or transcription (3.3.8). On the console it is decided (Q18): Cloudflare Turnstile in a non-interactive mode, loaded only on the console's log-in page (`<console-host>/login/`), not on `/forgot/` or `/reset/` (A15). It never asks her to do anything. If it shows a small status indicator (unverified), Sable places it and it is announced politely. If it can't run, the message is the "Bot check could not run" row below. For the app's own screens the provider is not decided (Q20).
- Display name is **not** asked here. First run asks "What should we call you?" next to naming the household, so sign-up stays at two fields.

### Buttons and links

| Element | Text |
|---|---|
| Primary (S4) | Log in |
| Primary (S1) | Create account |
| Primary (S5) | Send reset link |
| Primary (S6) | Save password |
| Google (S1, S4) | Continue with Google (Google's official button artwork and logo, per Google's branding rules, not Hearthlist tokens; Sable to place it) |
| Links | Forgot password? · Create account · Log in · Back to log in · Use a different email |
| Secondary | Resend email · Resend link · Send a new link |

One primary action per screen (HIG). Button text is a verb. The primary button stays enabled while loading (`aria-disabled`, repeat taps ignored) so focus is not lost.

### Messages (none reveals whether an email is registered)

| Where | Message |
|---|---|
| Email empty | Enter your email. |
| Email format | Enter an email like name@example.com. |
| Password empty (log in) | Enter your password. |
| Password too short | Use at least 12 characters. |
| Password found in known data leaks (only once Supabase's leaked-password check is on; it is a Pro plan feature) | This password has appeared in known data leaks. Choose a different one to keep your account safe. |
| Log in, wrong email or password, or the account has no password (Google-only) | That email and password don't match. Check them and try again, or reset your password. [Reset password] |
| Log in, email not confirmed | Your email isn't confirmed yet. Check your inbox for our link, or send it again. [Resend email] |
| Create account, any email | Always goes to S2. Never "already registered". |
| Forgot password, any email | Always the same success text (S5 below). |
| Too many tries | Too many tries. Wait a few minutes, then try again. |
| Offline | You're offline. Connect and try again. |
| Server or unknown | Couldn't log in. Try again in a moment. |
| Slow (over 10 s) | This is taking longer than usual. [Try again] |
| Bot check could not run | Couldn't check this request. Try again in a moment. |
| Storage blocked | Hearthlist couldn't save your login on this device. Try again outside private browsing. |
| New password same as current | Choose a password you haven't used here. |

Rules: error text sits under the field it concerns, with an icon and text (never colour alone); form-level errors sit above the primary button. No "Oops", no "invalid", no blame ("you entered"). Error colour is the Error token; Sable checks contrast in light and dark.

Enumeration (Vera A40, settled): sign-up for an existing confirmed email returns a look-alike success **only when Confirm email and Confirm phone are both on in Supabase**, even with the phone provider off. Both must be on, or the table's "always goes to S2" can't hold. Reset always shows the same message, and one message covers an unknown email and a wrong password. Accepted leftover: "Email not confirmed" shows that an account exists, but only to someone who already knows its password. Still unverified (Iris and Ada, see Handoff): that Supabase's responses match the table in practice, and link lifetimes. If any response reveals more, the UI still shows the table's text and the function layer evens out the response and its timing.

## 6. Flow: create account (email and password)

Entry: landing CTA (when live), `/app/` while signed out, invite link, Log in's "Create account".

| # | Screen | User action | System response | Email |
|---|---|---|---|---|
| 1 | S1 | Fills Email and Password (manager can fill), taps **Create account** | Client checks empty, format, length; errors inline, focus to the first one. Otherwise "Creating account…" | none |
| 2 | S2 | Reads | Same screen whether the address is new or already has an account. Focus on its h1 | Confirmation email (copy below) |
| 3 | S2 | Taps **Resend email** | 60 s cooldown starts; "Sent again." announced politely. Countdown is text updated at most every 10 s, not every second | Another email |
| 3b | S2 | Taps **Use a different email** | Back to S1, email field filled so it can be fixed | none |
| 4 | Mail app | Taps **Confirm email** | Opens `/app/auth/callback/` with `?token_hash=…&type=email` (usually in Safari, see section 13) | none |
| 5 | S3 | Waits | Skeleton "Confirming your email…" | none |
| 6a | Callback (S3 has no success screen) | none | Any browser or app: the link signs her in, so she goes straight to `/app/` (first run once it exists). No extra tap. Built and accepted 2026-12-08; optional toast "Email confirmed." | none |
| 6b | S3 | Link expired or used | Error state below | New email |
| 6c | S3 | Link expired or already used | "That link has expired." with **Send a new link** | New email |

S3 now shows only the error state. The success copy ("Email confirmed" screen) is retired because the link already signs her in. Lede on S4: "Log in to your Hearthlist account." (changed 2026-12-08: the old "Log in to see the list." promised a list that does not exist in v1).
S3 error: title **That link has expired**, body "Links work once, for a short while. We can send a new one.", buttons **Send a new link**, **Back to log in**.

Emails (templates for `data-auth-engineer` / `netlify-engineer`; plain text version too, button is also a visible URL):
- Confirm: subject "Confirm your email for Hearthlist". Body: "Tap the button to confirm your email and finish creating your account. If this wasn't you, ignore this email and nothing happens." Button **Confirm email**.
- No names, no household details, no marketing in either email. Sender name "Hearthlist". Sending domain `[SENDER DOMAIN]` is a placeholder until it exists.

Requirement: the confirmation link must work when opened in a different browser than the one used to sign up (Mail on iPhone opens links in Safari, not the installed app). ADR 0002 §1 and D10 settle it: email links use `token_hash` and `verifyOtp()`, which have no same-browser limit, and Vera agreed. If the ADR changes, a pasteable 6-digit code in the email is the fallback.

Sending: Supabase's built-in sender allows 2 emails an hour, only to team addresses, so custom SMTP (Resend) is needed before any real sign-up (Vera §9). Nothing in the UI changes.

## 7. Flow: log in, log out

### Log in (email and password)

| # | Screen | Action | Response |
|---|---|---|---|
| 1 | S4 | Manager or typing fills fields, taps **Log in** (or Enter / keyboard Go) | Checks empty and format. "Logging in…" |
| 2a | S4 | Success | Goes to `next` if valid, else `/app/`. If the profile has no household yet, first run. Focus on the destination's h1 |
| 2b | S4 | Failure | Message from section 5; focus moves to the Password field and the message is announced; email stays, password stays unless the browser clears it |

Landing rule: Log in is never a dead end. Every error has a visible next step (retry, reset, resend).

### Log out

- Where: Profile → **Log out** (a row at the bottom, normal text, not red: it is common and not destructive).
- No alert (HIG Alerts: don't confirm common, reversible actions). Result: S4 with a status line "You're logged out." Focus on the h1. Push is unlinked (`OneSignal.logout()`), cached household data and the outbox are cleared for privacy on shared phones.
- Exception, the one alert-like moment: if the offline outbox still holds changes, show an action sheet. Title **Some changes haven't synced**. Body "Connect to sync them, or log out and lose them." Buttons **Log out and discard** (destructive) and **Cancel**. Escape or swipe-down means Cancel.
- The console has its own Log out and its own rules (section 11.8).
- Logging out ends this device only. "Log out everywhere" is out of scope here (open question).

## 8. Flow: forgot password

| # | Screen | Action | Response | Email |
|---|---|---|---|---|
| 1 | S4 | Taps **Forgot password?** | S5, email carried over in memory if typed | none |
| 2 | S5 | Taps **Send reset link** | "Sending…", then the success state | Reset email, only if the address has an account |
| 3 | S5 success | Reads | Title **Check your email**, body "If {email} has an account, a link to reset the password is on its way. Nothing there? Check spam." Buttons **Resend link**, **Back to log in**. Resend has the same 60 s cooldown | |
| 4 | Mail | Taps **Choose a new password** | `/app/reset/` (`?token_hash=…&type=recovery`), usually in Safari | |
| 5 | S6 | Types new password, taps **Save password** | "Saving…" | none (optional "password changed" notice, see below) |
| 6 | S6 success | none | If the link was opened in the same browser or app as the request: logged in, to `/app/`, toast "Password updated. You're logged in." Otherwise: "Password updated. Log in with it." and a **Log in** button |
| 6b | S6 | Link expired or used | Title **That link has expired**, body "Links work once, for a short while.", button **Send a new link** (to S5, email filled if known) |

Reset email: subject "Reset your Hearthlist password". Body: "Tap the button to choose a new password. If you didn't ask for this, ignore this email. Your password hasn't changed." Button **Choose a new password**.

Notes:
- A Google-only person has no password. The same S5 flow lets her set one, which also gives her a way into the installed iPhone app if Google hand-off fails (section 13). Whether Supabase sends the reset to a Google-only address is unverified (Ada).
- Supabase's reset link creates a signed-in recovery session before the new password is set ([Supabase KB](https://supabase.com/kb/troubleshooting/password-reset-link-logs-user-in-without-prompting-for-a-new-password-e51b22)). Design requirement: while in recovery, show only S6 (no tabs, no app). If she leaves without saving, she is logged out. Vera to confirm.
- Optional notice email after any password change: subject "Your Hearthlist password was changed", body "If this wasn't you, reset your password now." Vera decides.

## 9. Flow: session expired

Cases and what she sees:

| Case | Behaviour |
|---|---|
| Access token expires, refresh works | Invisible. No screen. |
| Offline | Not an expiry. App works from cache; actions queue in the outbox. |
| Refresh fails or session revoked (password changed on another device, removed server-side) | Full screen S4 in "logged out" mode, not a modal that traps her |
| Console session (12 hours, then ends whatever she is doing) | Different rules and copy: section 11.8 |

S8 copy: status line above the form "You've been logged out. Log in to pick up where you left off." The email is not prefilled (nothing safe to keep from a dead session, shared phones) and the focus is on **Email**. If her last method was Google, the Google button comes first, same wording. **Forgot password?** stays.

Rules:
- Never throw her out mid-typing. Unsaved drafts (a new job, a note, a photo) are kept on the device, tied to her user ID, and restored after login with the toast "Welcome back. Your draft is saved."
- If a **different** person logs in on the same phone (partners share phones), the earlier drafts and outbox are not shown or sent for the new person, and are not deleted until the first person logs in again or logs out.
- Return to the exact screen via `next` (validated as above).
- The status line is a polite live region; focus goes to the password field, not the status line.

## 10. Flow: Continue with Google

| # | Screen | Action | Response |
|---|---|---|---|
| 1 | S4 or S1 | Taps **Continue with Google** | Button shows "Opening Google…"; if offline, banner instead and she stays. The tap starts the redirect (never automatic) |
| 2 | Google | Chooses an account and agrees | Google returns to `/app/auth/callback/` |
| 3 | S7 | Waits | Skeleton "Logging you in…" |
| 4a | | New person | A profile is created with role `user`, then first run |
| 4b | | Existing person | `/app/` or `next`. If the Google email matches an existing email account, Supabase may link them automatically (unverified, Vera to review the risk); the UI shows nothing special |
| 5 | Google | Cancels, taps Back, or denies | S4 with a neutral note (not red): "Google sign-in was cancelled. Try again, or use your email." |
| 6 | | Any other failure | S4 with "Couldn't finish signing in with Google. Try again, or use your email and password." |

Practical rules:
- Google is for the app only. The console has no Google button and no Google return page (decided, Q10).
- Handle the browser Back button returning to a frozen "Opening Google…" page: on `pageshow`, reset the button.
- "Continue with Google" is the same on log in and create account, so no one has to guess which to use. A first-time Google person is simply created.
- Google's own screen shows what is shared. Hearthlist asks for email and name only, nothing else. Google's OAuth consent screen needs the Terms and Privacy pages to exist (privacy skill); until then the button stays off in production.
- Apple's "Sign in with Apple" requirement applies to App Store apps, not to a PWA; unverified for any future wrapper.

## 11. The Agent Console: its own origin, its own login, two-step verification

Source: D13 and D14 in `docs/decisions.md`; Vera's review (`docs/security/auth-and-console-review.md`, rules A1 to A15, A20, A24 to A26, A32, A47, A49, V1, V2, and her answers in §17.4), and the owner's decisions of 2026-12-07; `docs/adr/0002-supabase-auth-and-roles.md` §5. The owner is the only person who ever sees these screens. They keep this spec's rules (plain words, no blame, a next step on every error) and say nothing about agents until the server has said yes.

### 11.1 Where the console lives, and how the owner reaches it

Two sites, two origins. The console sits at the root of its own host: there is no `/console/` prefix.

| Path, on `https://<console-host>` only | Screen | Notes |
|---|---|---|
| `/` | Shell, then C3, C4 or the Agents page | Holds no agent names, prompts or file paths until the server answers 200 (A12) |
| `/login/` | C1 Log in | Its own document. Turnstile (non-interactive) loads only here (A15, Q18) |
| `/forgot/` | C1b | S5 with the differences in 11.3. The link it sends goes to `/reset/` |
| `/reset/` | C1c | The recovery link (`?token_hash=…&type=recovery`) lands here. It checks the link, asks for the 6-digit code, then the new password (11.3, Q12). It removes the token from the address bar and sends no referrer |

The console has no callback page and no Google return (Q10), so **C2 is retired**; its number stays unused so references to C3 to C6 still work. Email templates build links from `{{ .RedirectTo }}`, so a console reset always lands on `<console-host>/reset/` and never on the main site (A47).

On `<main-host>` there is no console. A console address there is an unknown URL and shows S9, the site's ordinary "not available" page (A12, A20). The app's own `/app/login/` is not the console's log in.

How the owner gets there:
- **A bookmark.** She saves `https://<console-host>/` in the browser she uses for it (a computer, or Safari on iPhone) and keeps the dedicated account's login in her password manager.
- **Nothing in the product points to it.** No Agents row in Profile (removed from the earlier draft), no tab, no landing-page link, no email, no push, no deep link. The address is handed over in the owner runbook (Iris's `docs/auth/`, Nico's `docs/deployment-netlify.md`), never inside the app. The address is not a secret: the protection is the login, the role and the code. It just isn't advertised.
- **Two accounts** (A13). Her household account is an ordinary account in the app. The dedicated account is used only here. The console header shows "Logged in as {email}" so she can tell which one she is on. The app never shows a role or an admin badge.
- **Every new browser tab starts logged out**, and closing the tab ends access (A12a). A visit is: open the bookmark, log in (the password manager fills it), enter the code, Agents. Three screens and two submits, no extra taps.
- **iPhone:** use Safari. The console is not an installable app and is outside the app's `/app/` scope, so don't add it to the Home Screen (separate storage there; not tested).

### 11.2 Flow at a glance

```
Bookmark -> https://<console-host>/
 |
 +- no session ------------------------------> C1 Log in --(password ok)--+
 |                                                                         |
 +- session <--------------------------------------------------------------+
      |
      +- no verified authenticator -----------> C3 Set up --> "Two-step verification is on" --> /
      +- authenticator, not yet used this session (aal1) --> C4 Enter your code --> /
      +- code verified this session (aal2), the server is asked:
            200 (super_admin, live session, under 12 hours) ----> Agents page --> Approve --> C5
            401 (session ended or revoked) --------------------> C1 in "session ended" mode (11.8)
            403 or 404 ----------------------------------------> S9
```

A signed-in account that isn't `super_admin` goes through C3 or C4 like anyone else and sees S9 only after the code (A6). Nobody learns anything about roles before proving the second factor.

First-time order (owner runbook, for reference; A10, A32; Q9 decided):
1. The owner creates the dedicated account in the Supabase dashboard, already confirmed. The console has no Create account screen and no open sign-up.
2. **Test reset first.** From `https://<console-host>/forgot/` she asks for a reset link and finishes it at `/reset/`. This proves the mailbox works and that the link lands on the console host, not the main site (A47). The account has no authenticator yet, so this reset has no code step.
3. She logs in at `/login/`, then does C3 (enrollment).
4. After C3, **Continue** shows S9 ("This page isn't available"). That is expected: the role isn't given yet, and the screen must not hint otherwise (Q11, decided: the server stays role-blind until the code, A49).
5. She runs the guarded promotion SQL in the Supabase SQL editor (Ada's `docs/api/data-profiles.md` §4; run it once on a test project first). The role goes on only after the factor is verified.
6. She reloads `/`: C4, then the Agents page.

### 11.3 Screen inventory and states

| Screen | Empty (first view) | Loading | Error | Offline | Permission denied | Success |
|---|---|---|---|---|---|---|
| C1 Log in | Blank form | "Logging in…" | S4 messages (section 5) | Banner, form stays filled | n/a here; the role is checked later and shown as S9 | C3, C4 or Agents |
| C1b Forgot | As S5 | As S5 | As S5 | As S5 | n/a | Same message for every address |
| C1c Reset (`/reset/`) | n/a (opens from the link) | "Checking your link…", then "Checking…" and "Saving…" | "That link has expired"; code messages (11.4); S6 messages | Banner, retry on reconnect | n/a | C1 with "Password updated…" (below) |
| C2 | Retired: no callback page on the console | n/a | n/a | n/a | n/a | n/a |
| C3 step 1, About | Explains the app (no data needed) | "Getting your setup code…" after **Continue** | "Couldn't start setup." | Banner; **Continue** explains | n/a | Step 2 |
| C3 step 2, Add | QR, setup key, empty code field | "Checking…" | Code messages (11.4), "Setup didn't finish" | Banner; nothing is lost | n/a | Step 3 "Two-step verification is on" |
| C4 Enter your code | Empty code field | "Checking…" | Code messages (11.4) | Banner | After a good code, a non-admin sees S9 | Agents page |
| C5 Approve dialog | Empty code field, proposal summary | "Checking code…", then "Approving…" | Code messages; session ended | Banner inside the dialog; nothing is sent | A 403 closes it and shows S9; nothing is approved | "Approved." status on the proposal |
| C6 Session ending | n/a | n/a | n/a | Warning stays on screen | n/a | n/a |
| C1 in "session ended" mode | See 11.8 | as C1 | as C1 | Offline is not an expiry | n/a | Back where she was |
| S9 Not available | n/a | n/a | It is the error screen | Same | It is the "not allowed" screen | n/a |

The console has no offline mode and no service worker. Offline, it keeps what is on screen, says "You're offline. Connect to carry on.", and sends nothing.

C1 is S4 with these differences:
- h1 **Log in**, and nothing else about what this is. No mention of agents, the console or admins. HTML title "Log in – Hearthlist".
- No **Create account** link and no **Continue with Google** (decided: Google is off on the console, Q10).
- Bot check: Turnstile, non-interactive, on this page only (Q18). If it can't run: "Couldn't check this request. Try again in a moment."
- Same Email, Password and Show password fields, same errors (section 5), same help position. Help line: "Locked out? See the owner runbook. [OWNER RUNBOOK LINK]".
- Success goes to `next` (a path on `<console-host>` only; anything else is ignored) or `/`.

C1b and C1c are S5 and S6 with their copy unchanged, except where this table says otherwise. The console order is fixed (decided, Q12): **reset link, then the 6-digit code, then the new password, then every other session is signed out.**

| # | Screen | Action | Response |
|---|---|---|---|
| 1 | C1 | Taps **Forgot password?** | C1b, same text as S5. No bot check here |
| 2 | C1b | Taps **Send reset link** | The same success message for every address |
| 3 | Mail | Taps **Choose a new password** | Opens `https://<console-host>/reset/?token_hash=…&type=recovery`. "Checking your link…", then the token is removed from the address bar |
| 4 | `/reset/`, code step | Account has an authenticator (every account after C3) | The C4 screen: h1 **Enter your code**, body "Before you choose a new password, enter the 6-digit code for Hearthlist.", button **Verify**, links **Can't get a code?** (same note as C4) and **Back to log in**. Messages in 11.4. The new-password form is never shown before a good code, whatever Supabase itself enforces (T-MFA-5 records that) |
| 4b | `/reset/` | No authenticator yet (the test reset in the first-time order) | Skips to step 5 |
| 5 | C1c | Types a new password, taps **Save password** | "Saving…". The page then signs out every other session of this account, then this one |
| 6 | C1 | Reads | Status line: "Password updated. Every other device was logged out. Log in with your new password." She still does C4 at that log in |
| 6b | `/reset/` | Link expired or used | **That link has expired**, "Links work once, for a short while.", button **Send a new link** (to C1b) |
| 6c | `/reset/` | Her session ends before she saves (idle limit, closed tab) | C1b with "Your reset didn't finish. Send a new link to start again." |

### 11.4 The code field (used by C3, C4 and C5)

One component, three places, so the owner learns it once.

| Attribute | Value | Why |
|---|---|---|
| Label | "6-digit code", visible above the field | Visible labels (3.3.2) |
| `type` | `text`, never `number` | `number` drops leading zeros, adds a spinner and changes on scroll |
| `inputmode` | `numeric` | Digit keypad on phones |
| `autocomplete` | `one-time-code` | Password managers and iOS can offer the code |
| `autocapitalize`, `autocorrect`, `spellcheck` | `off`, `off`, `false` | |
| `enterkeyhint` | `go` | |
| `maxlength` | none | A pasted "123 456" must fit. Spaces and hyphens are removed before checking |
| Fields | One field, never six boxes | Six boxes break paste, autofill and screen readers (3.3.8) |
| Paste | Always allowed | 3.3.8 |
| Text | 16 px or larger (no iOS zoom), tabular numerals, at least 44 px tall | |
| Hint (below, `aria-describedby`) | "6 digits from your authenticator app. Spaces are fine." | |
| Submit | The button, or Enter. **Never automatic** on the sixth digit | Predictable (3.2.2) |
| After a wrong code | The text stays, selected, so typing replaces it; focus returns to the field | |
| Timing | The screen never times out. The 30-second rotation belongs to the authenticator app and the messages say what to do | No hidden timer (2.2.1) |

Messages for every code field:

| Where | Message |
|---|---|
| Empty | Enter the 6-digit code. |
| Not 6 digits | The code has 6 digits. Check your app and try again. |
| Wrong, expired or already used | That code didn't work. Codes change every 30 seconds, so wait for the next one and try again. |
| Second wrong code in a row | Add: "Still not working? Check that your phone's date and time are set automatically." |
| Too many tries | Too many tries. Wait a minute, then try again. |
| Code request timed out | That took a while. Enter the code your app shows now. (A fresh check starts behind the scenes.) |
| Offline | You're offline. Connect and try again. |
| Server or unknown | Couldn't check the code. Try again in a moment. |
| Slow (over 10 s) | This is taking longer than usual. [Try again] |

No message says "invalid", "incorrect" or "you entered". Errors sit under the field with an icon and text, never colour alone, and the field gets `aria-invalid` and `aria-describedby`.

### 11.5 Set up two-step verification (C3), once

Entry: signed in, no verified authenticator yet (A10). It is never shown to an account that already has one.

```
STEP 1 OF 2                              STEP 2 OF 2
+-----------------------------+          +-----------------------------+
| Set up two-step             |  h1      | Add Hearthlist to your app  |  h1
| verification                |          |                             |
| After your password, this   |          | 1. Open your authenticator  |
| account asks for a 6-digit  |          |    app and scan this code.  |
| code from an authenticator  |          |    +-------------+          |
| app. It changes every 30    |          |    |   QR code   |          |
| seconds, so a stolen        |          |    +-------------+          |
| password alone can't get in.|          | 2. Can't scan, or on this   |
|                             |          |    phone?                   |
| What's an authenticator app?|  h2      |    [Open in authenticator]  |
| A free app on your phone    |          |    Or type this setup key:  |
| that shows a new 6-digit    |          |    ABCD EFGH IJKL MNOP      |
| code every 30 seconds.      |          |    [Copy key]               |
| 1Password and Google        |          |    Write it down. Keep it   |
| Authenticator both work.    |          |    offline. Not shown again.|
| Install one, then continue. |          | 3. Enter the 6-digit code   |
| Best protection: use an app |          |    your app shows now.      |
| separate from where you keep|          |    6-digit code             |
| this account's password.    |          |    [                     ]  |
| [       Continue        ]   |          |    [ Verify and turn on  ]  |
| Log out                     |          |    Back                     |
+-----------------------------+          +-----------------------------+
```

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | Step 1 | Reads, installs an app if needed, taps **Continue** | "Getting your setup code…". The setup code is created only now, not on page load, so no half-finished setups pile up |
| 2 | Step 2 | Scans the QR code, **or** taps **Open in authenticator app** (same phone), **or** types or copies the setup key | Focus on the h1. The app now shows a code |
| 3 | Step 2 | Types or pastes the code, taps **Verify and turn on** | "Checking…" |
| 4 | Step 3 | Reads | h1 **Two-step verification is on**. Body: "From now on you'll enter a 6-digit code after your password." h2 **If you lose this phone**: "Add this account to a second authenticator app on another device. The owner runbook shows how. Keep the setup key written down offline, not in the password manager that holds this account's password. One place holding both would defeat the point." Button **Continue** (decided, Q13; no new screen for the second app, see Q19) |
| 4b | Step 2 | Taps **Back** | Back to step 1, and the unfinished setup is removed so nothing half-made is left |

Rules for step 2:
- **Setup key kept offline** (decided, Q13). Under the key: "Write it down. Keep it offline, not in your password manager. It won't be shown again." It is shown only here, so this is the one moment to copy it onto paper. **Copy key** stays for typing it into an app on the same device.
- **The QR code is never the only way.** The setup key is always visible as text, in groups of four that wrap at 320 px, with a **Copy key** button (announces "Setup key copied." politely). The QR image has alt text: "QR code for your authenticator app. The same setup is available as the key below."
- **Same-device setup.** On a phone she can't scan her own screen. **Open in authenticator app** opens the setup link with the `otpauth:` address (iOS and Android behaviour unverified; test T10). If nothing opens, the key is right there.
- The key and QR exist only on this screen: not in the URL, not logged, not kept after step 3. Account name in the app: the dedicated email; issuer "Hearthlist".
- Setup errors: wrong code uses 11.4. "Setup didn't finish. Start again." with **Start again** if the pending setup has gone. "Couldn't start setup. Try again in a moment." with **Try again**.
- If she opens C3 while an authenticator is already verified and her session isn't yet verified, she goes to C4 instead. Whether Supabase refuses a second enrollment in that case is unverified (T-MFA-4); the UI must not offer it either way.

C3 shows to any signed-in account on this origin that has no authenticator, because the role can't be given first (A10). It says nothing about agents. See Q11.

### 11.6 Enter your code at log in (C4)

Entry: after the password, when the account has an authenticator and this session hasn't used it yet (A6). Also on `/reset/`, before the new password (decided, Q12).

```
+-----------------------------+
| Enter your code             |  h1
| Open your authenticator app |
| and enter the 6-digit code  |
| for Hearthlist.             |
| 6-digit code                |
| [                        ]  |
| 6 digits from your app.     |
| Spaces are fine.            |
| [        Verify         ]   |
| Can't get a code?           |
| Use a different account     |
+-----------------------------+
```

| # | Action | Response |
|---|---|---|
| 1 | Opens the app, types or pastes the code (or the password manager fills it), taps **Verify** | "Checking…" |
| 2a | Good code | To `next` or `/`. The server is asked; 200 shows the Agents page, otherwise S9 |
| 2b | Bad code | Messages in 11.4; focus on the field; one `role="alert"` announcement |
| 3 | Taps **Can't get a code?** | Opens a note in place: "Open your authenticator app and look for Hearthlist. No longer have it? Use your second authenticator app, or add the account to a new app with the setup key you kept offline. Still stuck? See the owner runbook. [OWNER RUNBOOK LINK]" (decided, Q13) |
| 4 | Taps **Use a different account** | Logs out of this tab, back to C1 |

Buttons: primary **Verify**; links **Can't get a code?** and **Use a different account**. Copy never uses "factor", "AAL", "MFA" or "TOTP". The words are "two-step verification", "6-digit code" and "authenticator app".

### 11.7 Approve step-up (C5)

Entry: the proposal review screen, after she has read the full diff. Every Approve asks for a fresh code, even two in a row (A8). The server re-checks (A9); this screen only collects the code.

```
+-----------------------------------+
| Enter the 6-digit code to approve |  title
| {Proposal title}. {N} files will  |
| be committed to main.             |
| 6-digit code                      |
| [                              ]  |
| 6 digits from your authenticator  |
| app. Spaces are fine.             |
| [ Cancel ]            [ Approve ] |
+-----------------------------------+
```

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | Proposal | Taps **Approve** | Opens a modal dialog (a bottom sheet on a phone). Focus goes to the code field. A fresh check starts behind the scenes |
| 2 | Dialog | Types or pastes the code, taps **Approve** (or Enter) | "Checking code…", then "Approving…". Repeat taps are ignored; **Cancel** is unavailable once the commit is sent |
| 3a | Dialog | Good code | The dialog closes. The proposal shows "Approved. {N} files committed to main." with **View commit** `[commit link]`. Announced politely. Focus on the proposal's heading |
| 3b | Dialog | Bad code | Messages in 11.4; the dialog stays open, focus on the field |
| 3c | Dialog | **Cancel**, Escape or swipe down | Closes. Nothing is sent. Focus returns to **Approve** |
| 3d | Dialog | Session ended while open | Closes, C1 in "session ended" mode with the extra line "Your session ended before the approval went through. Nothing was approved." After login and code she lands on the same proposal and Approve is available again |
| 3e | Dialog | Her session has dropped to "code not used yet" (aal1) | Closes and shows C4. After it she returns to the proposal |
| 3f | Dialog | The proposal went stale (main changed) | Ines's existing stale screen. The code is not reused |

Copy: title **Enter the 6-digit code to approve**. Body "{Proposal title}. {N} files will be committed to main." (1 file when N is 1). Buttons **Cancel**, **Approve**. The summary is there so the code is never typed blind. The full diff is above the dialog (agent-console spec, not changed here).

Banner when the authenticator changed (A11; decided, Q14). If the server says this account's two-step verification changed since the owner last acknowledged it, a status banner sits at the top of the Agents page and again above the code field in this dialog: "Two-step verification was changed on this account on {date}. If that wasn't you, log out and check the account in Supabase." Button **Got it**.
- **Got it** is an audit event (user id, time, authenticator ids). It is announced politely: "Noted." A newer change raises the banner again.
- It does **not** clear after an Approve. Only **Got it** clears it, so approving never hides a change she hasn't looked at. The banner doesn't block Approve (A11 is not a veto condition).
- The list of authenticators comes from the server, never from the browser: a definer RPC that answers only for the caller (owner: Ada). Until it exists the banner is UX only and nothing relies on it.

If Vera's fallback for A8 is needed (Quinn's test T-MFA-2 shows a code doesn't refresh the timestamp), the dialog becomes one step with two fields, nothing else changes:
- Title **Confirm it's you to approve**. Fields: Password (`autocomplete="current-password"`, show toggle) then the 6-digit code. Button **Approve**.
- Password error: "That password doesn't match. Check it and try again." Re-entering the password here is allowed by WCAG 3.3.7 (security exception). Don't build this until the test says so (Q15).

### 11.8 The session ends

The console session lasts at most 12 hours from the primary log in (A3, A7), however busy she is, and sooner after 30 minutes with no activity (below). Nothing ends without warning, and nothing she typed is lost.

| Moment | What she sees | Copy |
|---|---|---|
| 15 minutes before the limit | A banner at the top of every console screen, announced once (`role="status"`). It stays, and the time is text, not a ticking clock | "Your console session ends at {4:30 p.m.}. Finish what you're doing, then log in again. [Log in again now]" |
| 1 minute before | One more polite announcement | "Your session ends in 1 minute." |
| **Log in again now** | Logs out this tab, keeps the draft, shows C1 with `next`. A new log in starts a new 12 hours | none |
| At the limit | Not a modal. C1 in "session ended" mode | Status line above the form: "Your session ended. For safety, the console logs you out after 12 hours. Log in to carry on." Email filled, focus on **Password** |
| Ended during Approve | Same, plus one line | "Your session ended before the approval went through. Nothing was approved." |
| Signed out elsewhere, or removed on the server | Same screen, different line | "You were logged out. Log in to carry on." |
| Role removed, or console switched off | S9 on the next request. Nothing typed is sent | none |
| Offline when the limit passes | Offline is not an expiry. The next request after she reconnects decides | "You're offline. Connect to carry on." |

If she has an unsent message, add under the status line: "Your draft is saved in this tab." It comes back after log in and code (decided, Q16). It is only her own unsent text, never agent output or proposal content. It lives in this tab's `sessionStorage` and is cleared on a voluntary log out, on **Use a different account** and when the tab closes.

Idle sign-out (decided, Q17; Vera's A4). A timer in the page only; nothing is kept on the server for it. A pointer, key, scroll or focus event counts as activity. Polling and an agent reply arriving do not. After 30 minutes with no activity the page signs this session out locally, which ends it on the server too, so the liveness check then refuses it. Suggestion for Ines: compare against the time of the last activity, not a counted interval, so a sleeping laptop signs out the moment it wakes.

| Moment | Copy |
|---|---|
| After 25 minutes with no activity | Status banner, announced once: "You'll be logged out in 5 minutes because nothing has happened for a while. [Stay logged in]" |
| **Stay logged in** | Counts as activity. The banner goes away |
| After 30 minutes | C1 in "session ended" mode, status line: "You were logged out after 30 minutes with no activity. Log in to carry on." Email filled, focus on **Password**, draft kept |

**Log out** (voluntary) is a button in the console header, no alert: C1 with "You're logged out." If she has an unsent message, an action sheet appears: title **You have an unsent message**, body "Log out and lose it?", buttons **Log out and discard** (destructive) and **Cancel**. Escape or swipe down means Cancel.

### 11.9 What non-admins and strangers see (S9), and what the server must do

| Who | What they see |
|---|---|
| Signed in on the console origin as `user`, after the code | S9 |
| Signed in as `user` with no authenticator | C3, then S9 |
| Signed out on `<console-host>/` | C1 (changed from the earlier draft, which showed S9: the console now has its own login and only the owner has the address) |
| Any unknown URL on either origin | S9 |
| Any console address on `<main-host>` | S9 (the main site has no console) |
| `super_admin`, code used, under 12 hours | The Agents page |

S9 copy is unchanged: title **This page isn't available**, body "Check the link, or head back to Hearthlist.", one button **Go to Hearthlist**, which now goes to `https://<main-host>/` on both origins (the console origin has no app). Same HTML title ("Page not available"), layout and focus order as the site's 404. There is no Log in link on S9 any more.

Requirements (UX needs them; Vera, Theo and Ines decide how):
1. Status codes are Vera's call (A26: 401 for a missing or expired token, 403 for a valid token without the role, 404 when the console is off). I withdrew my earlier request for identical codes. The screen is identical: the page maps 403 and 404 to S9, and 401 to C1.
2. Before a 200, the shell and C1, C3 and C4 contain no agent names, prompts or paths (A12, A14).
3. A role removed while the page is open: the next request shows S9, and typed text is not sent.
4. Which factor-and-session facts the page may ask the server for before the code is a Vera decision. The page must not reveal "not admin" before the code is verified (A6, A49; decided, Q11).

### 11.10 Accessibility for these screens (WCAG 2.2 AA)

| Criterion | How |
|---|---|
| 3.3.8 Accessible Authentication (Minimum) | Entering a code is transcription, so a mechanism is required: paste always works, `autocomplete="one-time-code"` lets password managers fill it, one field not six, no puzzle, no time pressure from the page. The QR code has the setup key as a text equivalent with Copy. The bot check on log in is non-interactive: no puzzle, no transcription |
| 3.3.7 Redundant Entry | The code is never asked twice for the same step. In the fallback Approve dialog the password is asked again for security, which the criterion allows |
| 2.2.1 Timing Adjustable | The only timers are the authenticator's 30-second code (set by the app, essential), the 12-hour limit (warned at 15 minutes and 1 minute, with **Log in again now**) and the 30-minute idle sign-out (decided; warned 5 minutes ahead with **Stay logged in**). Nothing else expires, and there is no countdown that updates every second |
| 3.3.1 / 3.3.3 | Errors in text with icon, say what to do, `aria-invalid` and `aria-describedby` |
| 3.2.2 On Input | No automatic submit on the sixth digit |
| 4.1.3 Status Messages | Code errors: `role="alert"` once. "Setup key copied.", "Approved.", the session warnings: polite `role="status"` |
| 2.5.8 Target Size | 44 x 44 px for every button and link here, the Copy key button and the code field |
| 2.4.11 Focus Not Obscured | The on-screen keyboard and the sheet never cover the code field (`visualViewport`, `scroll-padding`) |
| 1.4.4 / 1.4.10 | The setup key wraps at 320 px; 200 % text works; the QR code scales without a horizontal scroll |
| 1.1.1 | QR alt text as above; the key is real text, selectable |
| 3.2.6 Consistent Help | The help line sits in the same place as the app's auth screens |

Focus order (visual order equals DOM order):
- C1: Email, Password, Show password, Forgot password?, Log in, Help.
- C3 step 1: h1, Continue, Log out. Step 2: h1, Open in authenticator app, Copy key, 6-digit code, Verify and turn on, Back (the QR image is not a tab stop).
- C4: h1, 6-digit code, Verify, Can't get a code?, Use a different account.
- `/reset/` code step: h1, 6-digit code, Verify, Can't get a code?, Back to log in. Then C1c: h1, New password, Show password, Save password.
- C5: a modal `<dialog>` named by its title (`aria-labelledby`) and described by the summary (`aria-describedby`). Focus goes to the code field on open and is trapped. Then Cancel, then Approve. Escape means Cancel. On close, focus returns to **Approve**, or to the proposal heading after success.
- On every screen change: update `document.title` ("Enter your code – Hearthlist") and move focus to the h1 (`tabindex="-1"`), except the dialog above and C1 in "session ended" mode, where Password is the right first stop.

### 11.11 Tests I'd like added to the real-device list (for Quinn; T1 to T8 are in section 13)

| # | Case | Pass means |
|---|---|---|
| T9 | iPhone Safari, bookmark, log in, code from the authenticator or password manager | Three screens, code filled or pasted, Agents page opens |
| T10 | iPhone, C3 on the same phone, **Open in authenticator app** | The app offers to add the account. If not, the setup key works |
| T11 | Paste "123 456" and "123-456" into the code field | Accepted as 123456 |
| T12 | Session warnings with a shortened limit in the test project | Banner at 15 minutes and 1 minute, **Log in again now** keeps the draft |
| T13 | VoiceOver and keyboard on C3, C4 and C5 | QR alt text read, key readable, errors announced once, focus order as above |
| T14 | Phone clock set 2 minutes off | Wrong-code message appears and the date and time hint helps |
| T15 | Approve twice within a minute | Second Approve asks for a new code and the "already used" case reads well |
| T16 | Idle limit shortened in the test project | Banner 5 minutes before, **Stay logged in** clears it, then log out with the draft kept; the old token is refused afterwards |
| T17 | Console reset, start to end | Link host is `<console-host>`; order is link, code, new password; other sessions are signed out; the form never shows before the code |

## 12. Accessibility (WCAG 2.2 AA)

| Criterion | How these screens meet it |
|---|---|
| 3.3.8 Accessible Authentication (Minimum) | No memory test, transcription or puzzle. Paste allowed; password managers and iCloud Keychain work (`autocomplete` values above; test, see Handoff). Show password. Google is an alternative method. Email links and codes need no transcription between devices beyond the optional 6-digit code, which can be pasted |
| 3.3.7 Redundant Entry | Email carries between S4, S1, S5 and S8 in memory (not in the URL). Invite context survives sign-up (open question) |
| 3.3.1 / 3.3.3 Errors | Text, icon and colour; says what to do; `aria-invalid` and `aria-describedby` on the field |
| 3.3.2 Labels | Visible labels, never placeholder-only; hints stay visible |
| 2.5.8 Target Size | 44 x 44 px for buttons, links in forms, the Show password toggle |
| 2.4.11 Focus Not Obscured | The on-screen keyboard and the sticky button never cover the focused field: `scroll-padding`, `visualViewport` aware |
| 2.4.3 Focus order | See below |
| 3.2.6 Consistent Help | Help line in the same place on every auth screen |
| 4.1.3 Status Messages | Live regions for errors, "Sent again.", "Opening Google…", "Logging you in…" |
| 2.2.1 Timing | The resend cooldown is stated in text and nothing expires while she is typing |
| 1.4.4 / 1.4.10 | Works at 200 % text and 320 px width; no horizontal scroll |
| Two-step verification screens | Their own table, focus order and announcements: section 11.10 |
| 2.3.3 / reduced motion | Screen changes cross-fade only under reduced motion |

Focus order, S4: Continue with Google → Email → Password → Show password → Forgot password? → Log in → Create account → Help. S1 is the same, without Forgot password. Visual order equals DOM order.

Announcements and focus:
- On every screen change inside the app: update `document.title` ("Log in – Hearthlist"), move focus to the h1 (`tabindex="-1"`), no autofocus on page load (it opens the keyboard and hides context), except S8 where the filled email makes Password the right first stop.
- Failed submit: field errors are linked to their fields; focus goes to the first invalid field; one polite live region says "2 things need fixing". Credential errors: focus the Password field and announce the message via `role="alert"` (once).
- Loading: submit button gets `aria-busy`, label changes to the progress text; success is announced by the focus move.
- Keyboard: Enter submits; Escape closes the log-out action sheet; focus returns to the Log out row.
- Dark mode and Google button: Sable verifies contrast of inputs, errors and the Google button against both themes.
- Testing (qa-engineer): axe on every screen and state with the WCAG 2.2 AA tags; VoiceOver on a real iPhone in the installed app; a password manager fill test (iCloud Keychain, 1Password) because `autocomplete="email"` was specified as asked, while many guides recommend `autocomplete="username"` on login forms. If autofill fails on log in, switch S4's email field to `username`.

## 13. HIG notes: the installed iPhone app and redirects

### What is reported, and what is not verified

I found no Apple or WebKit statement for the current iOS version, only developer reports ([pwacompat #15](https://github.com/GoogleChromeLabs/pwacompat/issues/15), [PWABuilder #4816](https://github.com/pwa-builder/PWABuilder/issues/4816), [angular-oauth2-oidc #373](https://github.com/manfredsteyer/angular-oauth2-oidc/issues/373), [Stack Overflow](https://stackoverflow.com/questions/50635229/how-to-prevent-pwa-from-opening-links-and-auth0-single-sign-in-authentication-in)). They describe, from iOS 11.3 era to 2024:

1. A Home Screen web app that navigates to an outside page (Google) may open it in an in-app browser view or in Safari, and the result may not return to the app.
2. Home Screen apps and Safari keep separate storage, so a login completed in Safari does not log in the installed app.

**All of this is unverified on today's iOS.** I also believe, and have not verified, that Mail links open in Safari and never in the installed app, and that Google blocks sign-in in embedded web views. A real-device test is required.

### Design consequences (hold whatever the test says)

- Email and password work with no redirect, so they are the dependable path inside the installed app. The Google button never blocks the form below it.
- Email links (confirm, reset) are assumed to land in Safari. S3 and S6 therefore finish correctly there and say what to do next ("Using the Home Screen app? Open it and log in there"). Because the password is saved on the server, logging in inside the app afterwards works.
- First run is usually in Safari, before install (`ux-flows` journey 1). After Add to Home Screen the app opens signed out. S4 in installed mode shows the plain line "Log in once more to use Hearthlist on your Home Screen." (status text, not an error).
- Initiate Google from the installed app with a marker (`ctx=pwa`) in the redirect so the callback knows where it began. If the callback finishes in a different context than it began, it shows "You're logged in on Safari. Open Hearthlist from your Home Screen and log in there." with a link to **Forgot password?**-style set-a-password help for Google-only people.
- The console is a separate site and origin, so it is never inside the installed app and nothing links to it. The owner opens it from a bookmark in Safari or a desktop browser (section 11.1). Safari tabs keep their own storage, which suits the console: each new tab starts logged out.

### Real-device test to run at G1 (qa-engineer, with the owner's iPhone)

| # | Case | Pass means |
|---|---|---|
| T1 | Installed app, Continue with Google | Lands in the app, logged in, same screen as email log in |
| T2 | Installed app, Google, cancel at Google | Returns to S4 in the app with the neutral note |
| T3 | Installed app, Google, Back from Google | No stuck "Opening Google…" |
| T4 | Sign up in Safari, tap Mail link | S3 works; installed app then logs in with the password |
| T5 | Reset in Safari, then installed app | New password works in the app |
| T6 | Offline, cached session, open app | Opens, not logged out |
| T7 | Android Chrome installed app, same cases | Same results |
| T8 | VoiceOver and keyboard fill on S4 | Reads labels and errors, manager fills |

Decision rule: if T1 fails, show Google only in browser display mode (`@media (display-mode: browser)`), keep it off the installed S4 and S1, and keep the line "Signed up with Google? Use Forgot password once to set a password for this app." If T1 passes, nothing changes. Either outcome is recorded in `docs/decisions.md` by the orchestrator.

### HIG alignment
- No custom auth scheme, no plain-text passwords, no ask for anything but email (HIG Privacy). Passkeys are a later option and not in this scope.
- No alert at launch; only one alert-like surface (the unsynced-changes action sheet).
- Sheets: none in this flow; auth is full screen. Short, one primary action, plain words (HIG Writing).
- Notifications and camera are never requested here; reminders are asked after the first job (see `ios-reminders` journey).

## 14. Fairness, privacy, integrity

- The owner's household account is an ordinary account, so her partner sees no difference between them. The console account is separate and invisible in the app.
- Both partners use the identical screens. No copy refers to "the owner", "the admin" or "the account holder". Invite copy never names who invited her before she is logged in.
- No email in URLs or query strings (`?email=` leaks to logs and analytics). In-memory only.
- Analytics (when approved by Vera): event names such as `auth_login_failed`, `auth_google_cancelled`, IDs only, no emails, no error text from the user.
- No social proof, ratings, counts or "trusted by" on auth screens. No "free trial" or pricing on them either (pricing is a proposal to test).
- Terms and Privacy links are placeholders `[TERMS LINK]`, `[PRIVACY LINK]` until the documents exist (also needed by Google).

## 15. Open questions

Q3, Q4, Q6 and Q7 from the first draft were answered earlier and are removed. The other numbers are kept so earlier references still work. Decided questions are in the second table.

| # | Question | Who decides |
|---|---|---|
| Q1 | Google above or below the email form? Spec puts it above (one tap). Revisit after T1 | Owner, after test |
| Q2 | Invite acceptance across contexts: invite token lost between Mail, Safari and the app. ADR 0002 §8h proposes an invite code redeemed after a normal sign-up; proposal here: also match pending invites by the verified email after login | Ada, Theo |
| Q5 | "Log out everywhere" and "Change password" rows in Profile (Supabase's "require current password" and "secure password change", A39, will shape the change-password screen) | Owner (later spec) |
| Q8 | The real help address `[HELP EMAIL]`, the names `<main-host>` and `<console-host>` (the owner picks the console's `*.netlify.app` name when she creates the site), and `[OWNER RUNBOOK LINK]` | Owner, Nico |
| Q15 | Approve dialog: code only (11.7) is the design. Vera accepts the password-then-code fallback if test T-MFA-2 shows it is needed | Quinn, Vera |
| Q19 | Second authenticator (Q13): this spec leaves it to the owner runbook (it must be enrolled from a code-verified session on another device). Should the console get an "Add another authenticator" screen later? | Owner, Iris, Vera |
| Q20 | Bot protection on the app's sign-up and log-in screens: the same non-interactive Turnstile, and from when? | Owner, Vera |

### Decided (owner, 2026-12-07; Vera, §17.4)

| # | Decision | Where it is applied |
|---|---|---|
| Q9 | The owner creates the console account in the Supabase dashboard (already confirmed). No open sign-up on the console. Before the role is given she completes one test reset from the console host, which proves the mailbox and the link host (A32, A47) | 11.1, first-time order |
| Q10 | Google is off on the console: no button, no callback, no Google origin | 11.1, 11.3, section 10 |
| Q11 | C3 before the role is accepted. The server stays role-blind until the code (A49), so a non-admin sees S9 only after it | 11.2, 11.9 |
| Q12 | Console reset order: reset link, 6-digit code, new password, then every other session is signed out, then this one. Whether Supabase refuses a password change at the first level is still tested (T-MFA-5) | 11.3 |
| Q13 | Recovery: a second authenticator plus the setup key kept offline, not in the password manager that holds the password. Last resort: the owner removes the authenticator in the Supabase dashboard (runbook only) | 11.5, 11.6 |
| Q14 | The banner's **Got it** is an audit event. It doesn't clear after an Approve. The authenticator list comes from the server | 11.7 |
| Q16 | An unsent console message stays as a draft in the tab's `sessionStorage`: the owner's own text only, cleared on voluntary log out, on **Use a different account** and when the tab closes | 11.8 |
| Q17 | A 30-minute idle sign-out, client-side, with a warning at 25 minutes | 11.8 |
| Q18 | Cloudflare Turnstile, non-interactive, on the console log-in page only | 5, 11.3 |

## Handoff
Status: done
Changed: /home/user/techexperts/docs/design/flows/auth.md (all URLs now the canonical list, Q9 to Q14 and Q16 to Q18 applied and moved to a Decided table, C2 retired, console reset flow added, wireframe for C3 redrawn); /home/user/techexperts/docs/deployment-netlify.md (at the coordinator's mid-task request, outside my area: rate rule 1 now in code, 800 output tokens, `CHAT_ENABLED`, deploy-log and non-primary-host checks, step 0 wording)
Verified: re-read both owner decisions and Vera §17; every edit was an exact-match replacement that failed if the text was missing; grepped the spec for old paths, `[CONSOLE ORIGIN]`, `[MAIN ORIGIN]` and "8 characters" (see below). No code run, nothing tested.
Needs: agent-console-engineer (Ines) → build C1, C3 to C6 and `/forgot/`, `/reset/` at the root of `<console-host>` (11.1 to 11.8): reset order link, code, new password, then `signOut({ scope: "others" })` and local; idle timer with a 25-minute warning; the Got it audit event; Turnstile on `/login/` only.
Needs: supabase-auth-engineer (Iris) → runbook in `docs/auth/`: first-time order with the test reset, second authenticator, setup key offline, dashboard break-glass; `/reset/` removes the token and sends no referrer; templates use `{{ .RedirectTo }}`; T-MFA-5.
Needs: data-auth-engineer (Ada) → the server-side authenticator-list RPC (caller only) and the audit write for **Got it** (Q14).
Needs: netlify-engineer (Nico) → name `<console-host>`; Turnstile CSP on `/login/`; drop the console host from Google origins (L3); copy the canonical redirect list; review my edits to `docs/deployment-netlify.md`.
Needs: ui-designer-apple-liquid-glass (Sable) → C3 step 2 (setup key plus the offline note, wrapping at 320 px), the idle banner, the Turnstile indicator if any.
Needs: qa-engineer (Quinn) → add T16 and T17 to T9 to T15; T-MFA-5 and T-OAUTH-4.
Needs: agent-builder → `knowledge/ux-designer-apple-hig/docs/02` quotes Apple's "at least 8 characters" example (our minimum is 12); the `ux-flows` skill's console journey lacks the idle sign-out and Got it banner; `docs/decisions.md` should record the owner decisions (my source was a scratchpad file, not durable); `supabase-auth-flows`, `docs/04-agent-console.md`, `docs/decisions.md` and `docs/qa/auth-design-verification.md` still mention `/console/auth/callback` or `/app/auth/confirm` (see risks).
Risks / open questions: new Q19 (second-authenticator screen or runbook only) and Q20 (app bot protection). The setup key is shown once, at C3 step 2, so the offline copy depends on her doing it then. Unverified: that Turnstile's non-interactive mode shows an indicator, and Supabase's behaviour for a password change at the first level (T-MFA-5). The 25-minute idle warning is my addition to Vera's 30-minute rule (WCAG 2.2.1). The landing page must not mention login until the app is live.
