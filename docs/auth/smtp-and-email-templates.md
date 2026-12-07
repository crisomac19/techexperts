# Custom SMTP (Resend) and the email templates  (owner steps, both projects)

Why: the built-in sender delivers only to the project's team and only 2 emails an hour, so confirmation and reset fail for everyone else. Do this before any real sign-up. Settings rows 14 and 15: `docs/api/data-auth-settings.md`. Sources: https://supabase.com/docs/guides/auth/auth-smtp, https://supabase.com/docs/guides/auth/redirect-urls. Resend's own pages were not fetched: check its current SMTP details **(unverified)** below.

## A. Resend sending domain

1. In Resend add the sending domain, then add the SPF, DKIM and DMARC records it shows at your DNS host. Wait until Resend shows the domain verified.
2. Create an API key in Resend for Supabase's mail only, with sending permission and, if Resend offers it, limited to this domain **(unverified)**. Name it `supabase-auth-<project>`. This is a different key from the `RESEND_API_KEY` the app's functions use for their own mail: separate keys so one leak revokes one use.

## B. Supabase SMTP (`/dashboard/project/<ref>/auth/smtp`)

1. Enable custom SMTP. Resend's documented SMTP values, as I remember them **(unverified, check Resend's SMTP page)**: host `smtp.resend.com`, port `465`, username `resend`, password = the API key from A2.
2. Sender: an address on the verified domain (for example `no-reply@<your-domain>`) and the name Hearthlist.
3. The API key lives only in this Supabase page. Never in the repo, Netlify or chat. If it is ever shown elsewhere, revoke it in Resend and paste a new one here.
4. Email rate limit: Supabase imposes 30 per hour when custom SMTP is first saved. Review the number against expected sign-ups using Ada's section 2 (`docs/api/data-auth-settings.md`); do not raise it without a reason.
5. Send a test through sign-up on the dev project to a mailbox you own and confirm it lands (not spam) and shows your domain.

## C. Email templates (A47): `{{ .RedirectTo }}`, never `{{ .SiteURL }}`

Open Authentication, Emails (templates). Edit each template's link so it reads as below. The link shapes are defined in `docs/api/auth.md` section 3; do not change them here. Keep your template's existing copy; the words are Wren's.

| Template | Link text to use in the button and fallback URL |
|---|---|
| Confirm sign up | `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email` |
| Reset password | `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery` |
| Change email address | `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email_change` |
| Magic link, Invite user, Reauthenticate | Leave as they are. No flow uses them. Do not add a `{{ .SiteURL }}` link to any template |

Rules:
- After editing, search every template for `.SiteURL` and `.ConfirmationURL`: neither may remain in a link we use. `.ConfirmationURL` sends the person through Supabase's own verify page and an implicit-flow style redirect, which we do not use.
- The app's calls always pass `emailRedirectTo` or `redirectTo` with no query string (`docs/api/auth.md` section 2). If a link ever shows `??` or a missing host, a call forgot it.
- The allow-list must contain each target page (`supabase-providers-and-redirects.md`) or Supabase will not use it.

## D. Check (T-OAUTH-4)

1. Production or dev, from the main site: "Forgot password" for an account you own. Open the email and read the link **before** clicking: host `<main-host>`, path `/app/reset/`, with `token_hash` and `type=recovery`.
2. From the console site: its `/forgot/` page for the console account. Expected host `<console-host>`, path `/reset/`. A link to the main host here is a V1 failure: stop and report; do not click it.
3. Sign up with a new test address on the main site: link host `<main-host>`, path `/app/auth/callback/`, `type=email`.
4. Ask for the same reset for an address with no account: the page says the same thing as for a real one, and no email arrives (enumeration check, T-ENUM-1).
