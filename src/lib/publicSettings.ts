import type { DuesPlan } from '../types/database';

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '') ?? '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

export interface PublicCheckInConfig {
  duesRequired: boolean;
  termStartDate: string | null;
  activePlans: DuesPlan[];
}

function getHeaders(): HeadersInit {
  return {
    apikey: supabaseAnonKey,
    Authorization: `Bearer ${supabaseAnonKey}`,
    Accept: 'application/json',
  };
}

function normalizePlan(row: Record<string, unknown>): DuesPlan {
  return {
    id: String(row.id),
    term_id: String(row.term_id),
    name: String(row.name),
    coverage: row.coverage === 'annual' ? 'annual' : 'semester',
    base_amount: Number(row.base_amount),
    late_amount:
      row.late_amount === null || row.late_amount === undefined
        ? null
        : Number(row.late_amount),
    increase_after_weeks:
      row.increase_after_weeks === null || row.increase_after_weeks === undefined
        ? null
        : Number(row.increase_after_weeks),
    increase_date_override:
      typeof row.increase_date_override === 'string' &&
      row.increase_date_override.trim() !== ''
        ? row.increase_date_override.trim()
        : null,
    base_checkout_url: String(row.base_checkout_url),
    late_checkout_url:
      typeof row.late_checkout_url === 'string' &&
      row.late_checkout_url.trim() !== ''
        ? row.late_checkout_url.trim()
        : null,
    is_active: Boolean(row.is_active),
    sort_order: Number(row.sort_order ?? 0),
  };
}

/**
 * Public read-only query for the member landing page (`/`).
 * Queries PostgREST directly with the anon key so `/` does not pull the full
 * `@supabase/supabase-js` client into the initial public bundle.
 */
export async function fetchPublicCheckInConfig(): Promise<PublicCheckInConfig> {
  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      duesRequired: false,
      termStartDate: null,
      activePlans: [],
    };
  }

  const headers = getHeaders();
  const settingsRes = await fetch(
    `${supabaseUrl}/rest/v1/settings?select=active_term_id,dues_required&id=eq.1&limit=1`,
    { method: 'GET', headers },
  );

  if (!settingsRes.ok) {
    throw new Error(`Failed to load dues setting (${settingsRes.status})`);
  }

  const settingsRows = (await settingsRes.json()) as Array<{
    active_term_id?: string;
    dues_required?: boolean;
  }>;
  const settingsRow = settingsRows[0];
  const duesRequired = Boolean(settingsRow?.dues_required);
  const activeTermId = settingsRow?.active_term_id?.trim() ?? '';

  if (!activeTermId) {
    return { duesRequired, termStartDate: null, activePlans: [] };
  }

  const encodedTermId = encodeURIComponent(activeTermId);
  const [termRes, plansRes] = await Promise.all([
    fetch(
      `${supabaseUrl}/rest/v1/terms?select=start_date&id=eq.${encodedTermId}&limit=1`,
      { method: 'GET', headers },
    ),
    fetch(
      `${supabaseUrl}/rest/v1/dues_plans?select=id,term_id,name,coverage,base_amount,late_amount,increase_after_weeks,increase_date_override,base_checkout_url,late_checkout_url,is_active,sort_order&term_id=eq.${encodedTermId}&is_active=eq.true&order=sort_order.asc,created_at.asc`,
      { method: 'GET', headers },
    ),
  ]);

  let termStartDate: string | null = null;
  if (termRes.ok) {
    const termRows = (await termRes.json()) as Array<{
      start_date?: string | null;
    }>;
    const rawStart = termRows[0]?.start_date;
    termStartDate =
      typeof rawStart === 'string' && rawStart.trim() !== ''
        ? rawStart.trim()
        : null;
  }

  let activePlans: DuesPlan[] = [];
  if (plansRes.ok) {
    const planRows = (await plansRes.json()) as Record<string, unknown>[];
    activePlans = planRows.map(normalizePlan);
  }

  return { duesRequired, termStartDate, activePlans };
}
