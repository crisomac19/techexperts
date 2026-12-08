// One Supabase client per origin. PKCE is set explicitly (the library default is implicit, which puts tokens in the URL fragment: forbidden, V5).
// detectSessionInUrl is false: the callback page (flows.handleCallback) is the only code that exchanges ?code= or verifies ?token_hash=.
// autoRefreshToken and persistSession stay at their defaults. The console passes storage: window.sessionStorage and its own storageKey.
import { loadPublicConfig } from "./config.js";

export const VENDOR_FILE = "./vendor/supabase-js-2.120.0.esm.min.js"; // pinned; served from 'self'. docs/api/auth.md section 2.1

export async function createAuthClient({ config, createClient, storage, storageKey, fetchImpl } = {}) {
  const cfg = config ?? await loadPublicConfig({ fetchImpl });
  const make = createClient ?? (await import(VENDOR_FILE)).createClient;
  const auth = { flowType: "pkce", detectSessionInUrl: false };
  if (storage) auth.storage = storage;
  if (storageKey) auth.storageKey = storageKey;
  return make(cfg.supabaseUrl, cfg.publishableKey, { auth });
}
