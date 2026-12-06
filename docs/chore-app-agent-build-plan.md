# Chore App: Agent Build Plan

Dec 6, 2026 · @Cristian

## Overview

The app helps households plan and remember chores, keep photos of each chore, and hire a local handyman when a job is too big. Five agents build it in four phases on a free-tier stack: Supabase as the backbone, with Cloudinary, OneSignal, Resend, Twilio, Google Maps and Stripe around it.

| Job | API | Why this one | Free tier |
| --- | --- | --- | --- |
| Database, login, file storage, server functions | [Supabase](https://supabase.com/docs) | One dashboard for data, auth, photo storage and edge functions | Yes |
| Photo resizing, thumbnails, fast delivery | [Cloudinary](https://cloudinary.com/documentation) | Transforms photos by URL; keeps the app fast on phones | Yes |
| Push reminders | [OneSignal](https://documentation.onesignal.com/) | Unlimited free push to web and mobile | Yes |
| Email reminders and receipts | [Resend](https://resend.com/docs) | Clean API, works with React Email templates | Yes |
| Text reminders, phone verification for pros | [Twilio](https://www.twilio.com/docs) | SMS plus Verify codes in one account | Trial |
| Find pros nearby, maps, addresses | [Google Maps Places, JavaScript and Geocoding APIs](https://developers.google.com/maps/documentation) | Business search with ratings, plus map display | Yes |
| Payments and payouts to pros | [Stripe](https://docs.stripe.com/) (with Connect) | Collects from homeowners, pays handymen, keeps a fee | Test mode free |
| Homeowner and pro chat | [getstream.io](https://getstream.io/chat/docs/) | Ready-made chat; Supabase Realtime is the cheaper fallback | Yes |
| Smart suggestions from photos | [Google Gemini API](https://ai.google.dev/gemini-api/docs) | Reads a photo and suggests the chore or trade needed | Yes |
| Errors and analytics | [Sentry](https://docs.sentry.io/), [PostHog](https://posthog.com/docs) | Catch crashes, see what users do | Yes |

No API on the [directory](https://mcp-api.netlify.app/) offers a ready-made handyman network (Thumbtack, Angi and TaskRabbit are absent). Google Places finds pros to invite; the app's own pro sign-up and Stripe Connect turn them into bookable providers.

## Agent roster

Five agents, each owning a clear slice of the app and its APIs. The Backend agent owns the database schema; every other agent asks it for table changes instead of editing tables directly.

| Agent | Owns | APIs | Delivers |
| --- | --- | --- | --- |
| 1. Backend & Auth | Database schema, login, security rules, server functions | Supabase (Postgres, Auth, Storage, Edge Functions) | Tables, row-level security, sign-up for homeowners and pros, shared API layer |
| 2. Chores & Photos | Chore lists, schedules, recurring chores, photo upload and gallery | Supabase Storage, Cloudinary, Gemini (optional) | Chore screens, before/after photos, thumbnails, AI chore suggestions from a photo |
| 3. Reminders | Every notification the app sends | OneSignal, Resend, Twilio, Google Calendar API (optional) | Push, email and SMS reminders on schedule; quiet hours; user preferences |
| 4. Handyman Marketplace | Pro profiles, search, booking, chat, payments | Google Maps Places, JavaScript and Geocoding APIs; Stripe Connect; getstream.io; Twilio Verify | Find-a-pro map, pro onboarding, job requests, quotes, payment and payout |
| 5. QA & Release | Tests, error tracking, analytics, deployment | Sentry, PostHog, Netlify or Render | Test suite, monitoring, staging and production deploys |

If you run fewer agents, merge 2 and 3 first; keep Backend and Marketplace separate because both touch money and security.

## Build order

Build in four phases; the Backend agent goes first alone, then the agents fan out.

_(The original plan embedded a build-order diagram here: 4 phases, 3 gates. Reconstructed from the surrounding text: Phase 1: Backend & Auth alone. Phase 2: Chores & Photos and Reminders in parallel. Phase 3: Handyman Marketplace. Phase 4: QA & Release. See [03-architecture.md](03-architecture.md) for the phase gates.)_

Phase 2's two agents work side by side once login and storage exist. Handyman features wait until chores work, so the marketplace is built on a tested core.

## Data model

Eight core tables in Supabase cover the first release. Photos live in Supabase Storage; the table keeps only the file path and Cloudinary ID.

| Table | Key fields | Owner agent |
| --- | --- | --- |
| `profiles` | user id, name, role (homeowner or pro), phone, address, lat/lng | Backend |
| `households` | id, name, owner id, members | Backend |
| `chores` | id, household id, title, room, assignee, due date, repeat rule, status | Chores & Photos |
| `chore_photos` | id, chore id, storage path, Cloudinary id, kind (before, after, receipt), taken at | Chores & Photos |
| `reminders` | id, chore id, channel (push, email, SMS), send at, sent flag | Reminders |
| `pros` | user id, trades, service radius, hourly rate, verified flag, Stripe account id, rating | Marketplace |
| `jobs` | id, chore id, homeowner id, pro id, description, photos, quote, status, scheduled at | Marketplace |
| `payments` | id, job id, Stripe payment id, amount, platform fee, status | Marketplace |

Every table gets row-level security from day one: a household sees only its own chores and photos, and a pro sees only jobs sent to them.

## Rules for all agents

Paste these rules into every agent's instructions so they work the same way.

1. **Keys stay secret.** Every API key goes in `.env` or Supabase secrets and is called from an Edge Function. Only public keys (Supabase anon key, Google Maps browser key restricted to your domain, OneSignal app id, Stripe publishable key) may appear in front-end code.
2. **One schema owner.** Only the Backend agent writes database migrations. Others request changes in writing with the table, fields and reason.
3. **Security on every table.** No table ships without row-level security policies and a test that a second user cannot read the first user's data.
4. **Test mode first.** Stripe, Twilio and OneSignal run in test or sandbox mode until Phase 4 sign-off.
5. **Photos are private.** Storage buckets are private; the app serves photos through signed URLs or Cloudinary with restricted delivery.
6. **Shared contracts.** Each agent writes a short API note (endpoints, inputs, outputs) in the repo's `/docs` folder before others build on its work.
7. **Small merges.** One feature per branch and pull request; QA & Release reviews before merge.
8. **No real payments or messages to real people** without your explicit sign-off.

## Setup checklist

Create these accounts before the agents start, using one email for all of them. Phase 1 needs only the first three.

- [ ] GitHub repository for the project
- [ ] Supabase project: copy the project URL, anon key and service role key
- [ ] Netlify or Render account for hosting
- [ ] Cloudinary account: cloud name, API key and secret
- [ ] OneSignal app: app id and REST API key
- [ ] Resend account: API key and a verified sending domain
- [ ] Twilio trial: account SID, auth token, a phone number, and a Verify service
- [ ] Google Cloud project with Places, Maps JavaScript and Geocoding APIs enabled; one browser key restricted to your domain, one server key
- [ ] Stripe account in test mode with Connect turned on
- [ ] getstream.io app (or decide to use Supabase Realtime for chat)
- [ ] Google AI Studio key for Gemini (optional)
- [ ] Sentry and PostHog projects

Open questions to settle before Phase 3:

- [ ] Phone app, web app, or both? This decides Expo vs plain web and how push is set up.
- [ ] What fee does the app take per handyman job, if any?
- [ ] How are pros verified: phone code only, or ID and license checks too?

## Sources

- [Vibe Coding API Directory](https://mcp-api.netlify.app/), the list these APIs were chosen from
