# Google Cloud OAuth client for the main site  (owner steps, production)

Scope: "Continue with Google" on the **main site only**. The console has no Google sign-in (decision 7, review Q10), so the console host is not an origin here (this corrects `docs/deployment-netlify.md` section 5 and step 13). Source: https://supabase.com/docs/guides/auth/social-sign-in/auth-google (fetched 2026-12-07). I did not fetch Google's own help pages: Google's console screens and names change, so use the screen over my wording **(unverified)**.

You need: a Google account that owns the project (use the owner's, with 2-step verification on), the production Supabase project ready, and `<main-host>` known.

1. In the Google Cloud console create or pick a project named for Hearthlist (a project used for nothing else).
2. Open Google Auth Platform and set up:
   - **Audience:** External.
   - **Data access (scopes):** exactly `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`. Add nothing else: sensitive or restricted scopes trigger Google verification that "may take a long time" (Supabase docs).
   - **Branding:** app name Hearthlist, support email, the privacy policy and terms links once they exist (`privacy` skill rule 8). Brand verification "may take a few business days"; start early. Until you publish the app, only listed test users may sign in **(unverified)**: check the Audience page before launch.
3. Create an **OAuth client ID**, type **Web application**:
   - **Authorized JavaScript origins:** `https://<main-host>` and nothing else. Origin only, no path, no trailing slash. No `localhost`, and no console host.
   - **Authorized redirect URIs:** `https://<project-ref>.supabase.co/auth/v1/callback`. Copy it from the Google provider page in the Supabase dashboard rather than typing it.
4. Save the Client ID and Client Secret. Paste both into Supabase, Authentication, Providers, Google, on the **production** project (`supabase-providers-and-redirects.md`). The secret goes nowhere else: not the repo, not Netlify, not chat, not a note. If it is ever shown anywhere else, treat it as leaked: rotate it in Google, paste the new one in Supabase.
5. Consent screen host: without a custom domain on the Supabase project, people see `<project-ref>.supabase.co`, which Supabase notes makes phishing easier. A custom domain needs a paid plan **(unverified price)**. Decide before launch; for the pre-launch stage the default is acceptable.
6. Test (owner, then qa-engineer): sign in with Google on `https://<main-host>/app/login/` using an address with no existing account, then one that already has a password account. Linking is automatic by verified email (Ada's row 13); report what happens, since account linking behaviour was not verified **(unverified)**.

Checks that nothing is too wide: the origin list shows one entry; the redirect URI list shows one entry; the scopes list shows three.
