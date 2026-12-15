const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '') ?? '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

/**
 * Public read-only query for the member landing page (`/`).
 * Queries PostgREST directly with the anon key so `/` does not pull the full
 * `@supabase/supabase-js` client (Auth/Realtime/Storage/Functions) into the
 * initial public bundle.
 */
export async function fetchPublicDuesRequired(): Promise<boolean> {
  if (!supabaseUrl || !supabaseAnonKey) {
    return false;
  }

  const endpoint = `${supabaseUrl}/rest/v1/settings?select=dues_required&id=eq.1&limit=1`;
  const response = await fetch(endpoint, {
    method: 'GET',
    headers: {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${supabaseAnonKey}`,
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to load dues setting (${response.status})`);
  }

  const rows = (await response.json()) as Array<{ dues_required?: boolean }>;
  return Boolean(rows[0]?.dues_required);
}
