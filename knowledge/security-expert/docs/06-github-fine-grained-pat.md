# GitHub fine-grained personal access tokens

Source (fetched 2026-12-07, from the github/docs source): https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
Related: endpoint permission requirements are listed on each REST reference page, e.g. https://docs.github.com/rest/repos/contents

## What the docs say

- Fine-grained tokens get **specific permissions** (more control than classic scopes) and can be limited to **"Only select repositories"** of one **resource owner**. Organizations can require approval for them; a token stays `pending` until approved.
- **Expiration** is chosen at creation. A pre-filled creation URL takes `expires_in` from 1 to 366 days (or `none`), default 30. Org and enterprise policies can cap the lifetime.
- GitHub says: "choose the minimal permissions necessary". Each REST endpoint's reference states whether fine-grained tokens work and which permissions it needs.
- Repository permissions include `contents` (read/write), `metadata` (read, always included), `pull_requests`, `workflows` (write), `administration`, `actions` and others.
- Fine-grained tokens don't support every classic-token feature. GitHub keeps a limitations list.
- Classic tokens can reach every repository the user can. GitHub recommends fine-grained tokens instead.

## What this means for Hearthlist (decision D7)

- Resource owner: the owner's account. Repository access: **only `techexperts`**.
- Permissions:
  - **Contents: Read and write**;
  - Metadata: Read (automatic);
  - **nothing else**: no Pull requests, no Workflows, no Administration, no Actions.
- Without Workflows permission the console can't change `.github/workflows/*`. That's a deliberate second wall behind the path allow-list.
- Expiration: 90 days. Store it as `CONSOLE_GITHUB_TOKEN` in the console site's Netlify env vars only, with a Production-context value only (A48). Note the expiry in the owner's calendar.
- If it leaks: revoke it in GitHub settings, create a new one, update the Netlify env var, then redeploy (env var changes apply on the next deploy).
