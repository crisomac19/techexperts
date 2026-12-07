# Flow spec: Log in, sign up and roles

Owner: Wren (UX). Status: draft for review. Design only: nothing here is built or live.
Format: `ux-flows` skill. Sources: `docs/hearthlist-product-document.md` (voice, tokens), `docs/decisions.md`, `docs/02-pwa-installability.md`, `docs/04-agent-console.md`, the HIG notes in `knowledge/ux-designer-apple-hig/docs/`, WCAG 2.2.

Pre-launch rule (content-integrity, `hearthlist-product`): the landing page, the product document and `netlify/lib/system-prompt.mjs` must not say people can log in until the app is live. This spec adds nothing to the landing page today.

## 1. Goal

Jessica, at 11 p.m., one hand, gets into the app in as few taps as possible, never feels blamed when something fails, and never loses what she was typing. Her partner gets exactly the same flow: neither person is "the account owner" at the login level. Only the owner's own account (role `super_admin`) can use the Agents page, and nobody else can tell it exists.

Words used everywhere: **Log in**, **Log out**, **Create account** (not "Sign in", "Sign up", "Register"). Same word for the same thing on every screen (HIG Writing).

## 2. Where login sits

| Area | Path | Who can open it | What happens otherwise |
|---|---|---|---|
| Landing page | `/` | Everyone | Never gated. No Supabase code, no auth state. When the app is live: a text link **Log in** in the nav beside the primary CTA, and the CTA goes to `/app/signup`. |
| Auth screens | `/app/login`, `/app/signup`, `/app/forgot`, `/app/reset`, `/app/auth/callback` | Everyone | Signed-in people who open `/app/login` or `/app/signup` go straight to `/app/`. |
| The app | `/app/*` | Signed-in users | Signed out: `/app/login?next=<path>`. `next` must be a same-origin path under `/app/` (no open redirect). |
| Agent Console (Agents page) | `/console/` | `profiles.role = super_admin` only | Everyone else gets the generic "This page isn't available" screen (section 11). |

Why auth lives under `/app/`: the installed app's scope is `/app/`, so login, reset and the confirmation page stay inside it. Only the Google redirect and email links leave the scope (section 13).

Roles at login level: `profiles.role` is a platform role (`user`, `super_admin`). It is never shown to users, never confused with household roles, and there is no "admin" badge anywhere.

## 3. Screen inventory and states

Auth screens have no tab bar and no navigation bar (nothing to navigate to yet). Signed-in screens keep the five tabs (Home, Jobs, Add, Pros, Profile); no tab is ever hidden or disabled (HIG Tab bars).

State columns follow the spec format. "n/a" says why.

| Screen | Empty (first view) | Loading | Error | Offline | Permission denied | Success |
|---|---|---|---|---|---|---|
| S1 Create account | Blank form, Google button above it | Button says "Creating account…"; second tap ignored | Field and form errors (section 5) | Banner, form stays filled | n/a (no permission needed) | S2 Check your email |
| S2 Check your email | Shown only after S1 | "Sending again…" on Resend | Resend fails: "Couldn't send. Try again in a moment." | "You're offline. Connect to send it again." | n/a | "Sent again." |
| S3 Email confirmed (callback) | n/a | Skeleton + "Confirming your email…" | Expired or used link | Banner, retry on reconnect | n/a | Into first run, or "Log in to continue" |
| S4 Log in | Blank form | Button says "Logging in…" | Credentials, rate limit, server | Banner; button stays tappable and explains | Browser blocks storage: see section 5 | `/app/` or `next` |
| S5 Forgot password | Blank form | "Sending…" | Only format errors and rate limit (never "no such account") | Banner | n/a | Same message for every address |
| S6 Set new password | Empty field | Skeleton while the link is checked, then "Saving…" | Expired link, too short, same as current | Banner | n/a | Logged in, to `/app/` |
| S7 Google hand-off | n/a | "Opening Google…", then "Logging you in…" | Failed (section 10) | Banner before leaving the app | Cancelled or denied at Google: gentle note | `/app/` or first run |
| S8 Logged out (expired) | n/a | as S4 | as S4 | Offline is **not** logged out | n/a | Back where she was, draft restored |
| S9 Not available | n/a | n/a | It is the error screen | Same | It is the "not allowed" screen, worded as "not available" | n/a |

Offline rule: being offline never logs anyone out. If a session is cached, the app opens and works from cache; the outbox waits (see section 9).

## 4. Wireframes

```
S4 LOG IN                              S1 CREATE ACCOUNT
+-----------------------------+        +-----------------------------+
|  Hearthlist (logo)          |        |  Hearthlist (logo)          |
|  Welcome back               |  h1    |  Create your account        |  h1
|  Log in to see the list.    |        |  Use Google, or an email    |
|                             |        |  and a password.            |
|  [G  Continue with Google ] |  44+   |  [G  Continue with Google ] |
|  ---------- or ----------   |        |  ---------- or ----------   |
|  Email                      |        |  Email                      |
|  [ name@example.com      ]  |        |  [                       ]  |
|  Password                   |        |  Password                   |
|  [ ************  ] [Show]   |        |  [              ] [Show]    |
|  Forgot password?           |        |  Use at least 8 characters. |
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
|  [  Resend email  ]         |        |  Use at least 8 characters. |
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
| Password, create / reset | Password / New password | `type="password"` `autocomplete="new-password"` `enterkeyhint="go"` | "Use at least 8 characters." and on S1 "A password manager works here." |
| Show password | Button next to the field, label "Show password" | `aria-pressed` toggles; field switches between `password` and `text`; it never re-hides on its own | none |

- Password rules: minimum 8 characters, no maximum below 64, **no** forced symbols or mixed case (they push people to reuse passwords). Paste is never blocked. Name `email`/`password` on inputs so password managers recognise the form.
- No confirm-password field: Show password replaces it and halves the typing (WCAG 3.3.8 spirit; less effort at 11 p.m.).
- No CAPTCHA that needs a puzzle or transcription. If bot protection is needed, it must be invisible (Vera/Theo decide).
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
| Password too short | Use at least 8 characters. |
| Log in, wrong email or password, or the account has no password (Google-only) | That email and password don't match. Check them and try again, or reset your password. [Reset password] |
| Log in, email not confirmed | Your email isn't confirmed yet. Check your inbox for our link, or send it again. [Resend email] |
| Create account, any email | Always goes to S2. Never "already registered". |
| Forgot password, any email | Always the same success text (S5 below). |
| Too many tries | Too many tries. Wait a few minutes, then try again. |
| Offline | You're offline. Connect and try again. |
| Server or unknown | Couldn't log in. Try again in a moment. |
| Slow (over 10 s) | This is taking longer than usual. [Try again] |
| Storage blocked | Hearthlist couldn't save your login on this device. Try again outside private browsing. |
| New password same as current | Choose a password you haven't used here. |

Rules: error text sits under the field it concerns, with an icon and text (never colour alone); form-level errors sit above the primary button. No "Oops", no "invalid", no blame ("you entered"). Error colour is the Error token; Sable checks contrast in light and dark.

Unverified (for Ada / supabase-auth-engineer, see Handoff): that Supabase's own responses really match this table. With "Confirm email" on, I expect sign-up for an existing address to return a success-shaped response without an error, and the "Email not confirmed" error to appear only after a correct password. If either reveals more, the UI must still show the table's text, and the function layer must normalise the response and the response time.

## 6. Flow: create account (email and password)

Entry: landing CTA (when live), `/app/` while signed out, invite link, Log in's "Create account".

| # | Screen | User action | System response | Email |
|---|---|---|---|---|
| 1 | S1 | Fills Email and Password (manager can fill), taps **Create account** | Client checks empty, format, length; errors inline, focus to the first one. Otherwise "Creating account…" | none |
| 2 | S2 | Reads | Same screen whether the address is new or already has an account. Focus on its h1 | Confirmation email (copy below) |
| 3 | S2 | Taps **Resend email** | 60 s cooldown starts; "Sent again." announced politely. Countdown is text updated at most every 10 s, not every second | Another email |
| 3b | S2 | Taps **Use a different email** | Back to S1, email field filled so it can be fixed | none |
| 4 | Mail app | Taps **Confirm email** | Opens `/app/auth/callback` (usually in Safari, see section 13) | none |
| 5 | S3 | Waits | Skeleton "Confirming your email…" | none |
| 6a | S3, same browser or app as step 1 | none | Straight into first run (name the household). No extra tap | none |
| 6b | S3, different browser or app | Taps **Log in** | "Email confirmed. Log in to continue." then S4 with the email filled in memory only | none |
| 6c | S3 | Link expired or already used | "That link has expired." with **Send a new link** | New email |

S3 copy: title **Email confirmed**, body "You're all set. Log in to continue.", button **Log in**. Extra line when on iPhone: "Using the Home Screen app? Open it and log in there."
S3 error: title **That link has expired**, body "Links work once, for a short while. We can send a new one.", buttons **Send a new link**, **Back to log in**.

Emails (templates for `data-auth-engineer` / `netlify-engineer`; plain text version too, button is also a visible URL):
- Confirm: subject "Confirm your email for Hearthlist". Body: "Tap the button to confirm your email and finish creating your account. If this wasn't you, ignore this email and nothing happens." Button **Confirm email**.
- No names, no household details, no marketing in either email. Sender name "Hearthlist". Sending domain `[SENDER DOMAIN]` is a placeholder until it exists.

Requirement, not an implementation choice: the confirmation link must work when opened in a different browser than the one used to sign up (Mail on iPhone opens links in Safari, not the installed app). If the chosen flow can't, add a 6-digit code to the email that can be typed in S2. Theo decides.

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
- Logging out ends this device only. "Log out everywhere" is out of scope here (open question).

## 8. Flow: forgot password

| # | Screen | Action | Response | Email |
|---|---|---|---|---|
| 1 | S4 | Taps **Forgot password?** | S5, email carried over in memory if typed | none |
| 2 | S5 | Taps **Send reset link** | "Sending…", then the success state | Reset email, only if the address has an account |
| 3 | S5 success | Reads | Title **Check your email**, body "If {email} has an account, a link to reset the password is on its way. Nothing there? Check spam." Buttons **Resend link**, **Back to log in**. Resend has the same 60 s cooldown | |
| 4 | Mail | Taps **Choose a new password** | `/app/reset`, usually in Safari | |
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

S8 copy: status line above the form "You've been logged out. Log in to pick up where you left off." Email is filled and the focus is on **Password**. If her last method was Google, the Google button comes first, same wording. **Forgot password?** stays.

Rules:
- Never throw her out mid-typing. Unsaved drafts (a new job, a note, a photo) are kept on the device, tied to her user ID, and restored after login with the toast "Welcome back. Your draft is saved."
- If a **different** person logs in on the same phone (partners share phones), the earlier drafts and outbox are not shown or sent for the new person, and are not deleted until the first person logs in again or logs out.
- Return to the exact screen via `next` (validated as above).
- The status line is a polite live region; focus goes to the password field, not the status line.

## 10. Flow: Continue with Google

| # | Screen | Action | Response |
|---|---|---|---|
| 1 | S4 or S1 | Taps **Continue with Google** | Button shows "Opening Google…"; if offline, banner instead and she stays. The tap starts the redirect (never automatic) |
| 2 | Google | Chooses an account and agrees | Google returns to `/app/auth/callback` |
| 3 | S7 | Waits | Skeleton "Logging you in…" |
| 4a | | New person | A profile is created with role `user`, then first run |
| 4b | | Existing person | `/app/` or `next`. If the Google email matches an existing email account, Supabase may link them automatically (unverified, Vera to review the risk); the UI shows nothing special |
| 5 | Google | Cancels, taps Back, or denies | S4 with a neutral note (not red): "Google sign-in was cancelled. Try again, or use your email." |
| 6 | | Any other failure | S4 with "Couldn't finish signing in with Google. Try again, or use your email and password." |

Practical rules:
- Handle the browser Back button returning to a frozen "Opening Google…" page: on `pageshow`, reset the button.
- "Continue with Google" is the same on log in and create account, so no one has to guess which to use. A first-time Google person is simply created.
- Google's own screen shows what is shared. Hearthlist asks for email and name only, nothing else. Google's OAuth consent screen needs the Terms and Privacy pages to exist (privacy skill); until then the button stays off in production.
- Apple's "Sign in with Apple" requirement applies to App Store apps, not to a PWA; unverified for any future wrapper.

## 11. Flow: a user without super_admin and the Agents page

Goal: no leak. The screen says nothing about agents, permissions or an admin.

| Who | What they see |
|---|---|
| Signed in as `user` opens `/console/` | S9 |
| Signed out opens `/console/` | S9, identical (the footer link **Log in** is on every not-available screen when signed out, and carries no `next`) |
| Opens any URL that doesn't exist | S9, identical |
| `super_admin` | The Agents page |
| Role removed while the page is open | Next request fails, the page is replaced by S9; typed text is not sent |

S9 copy: title **This page isn't available**, body "Check the link, or head back to Hearthlist.", one button **Go to Hearthlist** (to `/app/` if signed in, `/` otherwise). Same HTML title ("Page not available"), same layout, same focus order as the site's 404.

No Agents row in Profile, no tab, no search result, no deep link anywhere for non-admins. For `super_admin` only, Profile shows one row **Agents** that opens `/console/` (see section 13 for iOS). Hiding the row is courtesy, not security: every Agents call, chat and Approve is checked on the server.

Requirements to Theo and Vera (UX needs them, they decide how):
1. Server answers non-admins with the same status, body and timing as an unknown URL (404, not 403), and the same for chat and Approve endpoints.
2. The static files under `/console/` are public unless served through a function. They must be an empty shell that holds no agent names, prompts or file paths until the server confirms `super_admin`.
3. `docs/04-agent-console.md` still describes a separate console password gate. If it stays as a second step for `super_admin`, a "Console password" screen is needed and not specified here. If it is replaced, update docs 04.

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
- The Agents page (`/console/`) is outside the app scope. An iPhone may show it in an in-app sheet with separate storage, so the owner is asked to use Safari or a desktop browser. No link to it for anyone else.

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

- Both partners use the identical screens. No copy refers to "the owner", "the admin" or "the account holder". Invite copy never names who invited her before she is logged in.
- No email in URLs or query strings (`?email=` leaks to logs and analytics). In-memory only.
- Analytics (when approved by Vera): event names such as `auth_login_failed`, `auth_google_cancelled`, IDs only, no emails, no error text from the user.
- No social proof, ratings, counts or "trusted by" on auth screens. No "free trial" or pricing on them either (pricing is a proposal to test).
- Terms and Privacy links are placeholders `[TERMS LINK]`, `[PRIVACY LINK]` until the documents exist (also needed by Google).

## 15. Open questions

| # | Question | Who decides |
|---|---|---|
| Q1 | Google above or below the email form? Spec puts it above (one tap). Revisit after T1 | Owner, after test |
| Q2 | Invite acceptance across contexts: invite token lost between Mail, Safari and the app. Proposal: match pending invites by the verified email after login | Ada, Theo |
| Q3 | Confirmation flow that works across browsers (token hash, or a 6-digit code) | Theo, Ada |
| Q4 | Console password gate: keep as a second step, or replace with `super_admin` | Owner, Vera |
| Q5 | "Log out everywhere" and "Change password" rows in Profile | Owner (later spec) |
| Q6 | Supabase built-in email sending has strict limits and is for testing; custom SMTP (Resend) before real users. Confirm the current limits | Nico, Ada |
| Q7 | Auto-linking Google and email accounts with the same address | Vera |
| Q8 | Real help address `[HELP EMAIL]` | Owner |

## Handoff
Status: done
Changed: /home/user/techexperts/docs/design/flows/auth.md
Verified: checked against docs/decisions.md, docs/02-pwa-installability.md, docs/04-agent-console.md, the product document's voice, my HIG notes and the WCAG 2.2 table. Searched the web for the iOS OAuth behaviour and the Supabase recovery-session behaviour (sources linked inline): iOS findings are developer reports only, not official and not tested; no code was run. Not verified: Supabase's exact error and obfuscation behaviour, link lifetimes, email rate limits, account linking, Google's embedded web view policy.
Needs: data-auth-engineer (Ada) → check Supabase behaviours in sections 5, 6, 8, 10: sign-up and reset for existing or Google-only emails, unconfirmed login error, link lifetime, auto-linking; email templates from section 6 and 8; pending invites matched by verified email (Q2).
Needs: software-architect (Theo) → confirmation and reset links that work across browsers (Q3); console shell and `/console/` static exposure (section 11); sign-out clears cache and outbox.
Needs: security-expert (Vera) → review section 11 (identical non-admin response, no leak, role revocation), the recovery-session rule, account linking (Q7), rate limits and invisible bot protection.
Needs: ui-designer-apple-liquid-glass (Sable) → visuals for S1 to S9, Google's official button in light and dark, error and note styles with contrast.
Needs: mobile-pwa-expert (Juno) → later, when building: auth screens under `/app/`, `next` validation, `pageshow` reset, draft restore per user, display-mode handling, focus and live-region behaviour.
Needs: qa-engineer (Quinn) → plan tests T1 to T8 on a real iPhone, plus axe and password-manager fill.
Needs: agent-builder → knowledge conflicts: `knowledge/ux-designer-apple-hig/docs/03-hig-privacy-permissions.md` says sign-in is "magic link or passkeys, no custom password rules"; the owner decided email and password plus Google, which wins (I kept the "no forced complexity rules" part). `docs/01` there lists tabs as "Jobs · Home · Pros · Household" while my definition and the product document say Home, Jobs, Add, Pros, Profile (I used the latter). Also `docs/04-agent-console.md` describes a console password gate that this spec's brief replaces (Q4).
Risks / open questions: the iOS redirect behaviour (section 13) can change the Google design; everything on iOS is unverified until T1 to T8. Q1 to Q8 above. The landing page must not mention login until the app is live.
