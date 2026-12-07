# Resend: send an email

Source (fetched 2026-12-07): https://resend.com/docs/api-reference/emails/send-email

## What the docs say

- `POST https://api.resend.com/emails` with `Authorization: Bearer re_...`. Body fields include `from`, `to` (array), `subject`, `html` (or `text`), optional `replyTo` (as the page names it), `cc`, `bcc`, `scheduledAt`, `attachments` ("max 40MB per email, after Base64 encoding"), `tags` (key/value pairs).
- The official Node SDK: `new Resend(key)`; `const { data, error } = await resend.emails.send({...})` (it returns an error object rather than throwing).
- **`Idempotency-Key` header** "to prevent duplicated emails": a unique key per API request, keys expire after **24 hours**, maximum length **256 characters**.

## What this means for Hearthlist

- `netlify/lib/email.mjs` is the only module that calls Resend. `RESEND_API_KEY` lives in Netlify env vars.
- Every send carries an idempotency key built from our own event (e.g. `reminder:{reminder_id}:{date}`), so a retried function never mails twice.
- Retry on network errors and `5xx` with backoff, up to 3 attempts, inside the function's time budget; don't retry `4xx` (bad address or payload).
- Until the owner signs off, emails go only to the owner's own test addresses (no messages to real people without sign-off).
