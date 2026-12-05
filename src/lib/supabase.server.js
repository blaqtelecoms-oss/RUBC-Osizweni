import { createClient } from "@supabase/supabase-js";

/**
 * Create request-scoped Supabase clients. Use `client` for caller-scoped work;
 * `service` bypasses RLS and is only available to server handlers that need it.
 */

const url = process.env.SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL;
const anonKey =
  process.env.SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

function makeClient(key, accessToken) {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {},
  });
}

export function createServerSupabase(accessToken) {
  if (!url || !anonKey) {
    throw new Error("Supabase server access is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY.");
  }
  return {
    accessToken,
    client: makeClient(anonKey, accessToken),
    service: serviceKey ? makeClient(serviceKey) : null,
  };
}
