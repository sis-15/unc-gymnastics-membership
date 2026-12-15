import type { DuesPlan } from '../types/database';

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '') ?? '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

export interface PublicCheckInConfig {
  duesRequired: boolean;
  activePlans: DuesPlan[];
}

export interface PublicCheckoutButton {
  key: string;
  label: string;
  url: string;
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
    base_checkout_url: String(row.base_checkout_url),
    is_active: Boolean(row.is_active),
    sort_order: Number(row.sort_order ?? 0),
  };
}

/**
 * Resolves the Pay Dues button(s) for the public check-in page without prices.
 * Falls back to `fallbackUrl` when no active links are configured, and collapses
 * to a single "Pay Dues" button when all active links share the same URL.
 */
export function resolvePublicCheckoutButtons(
  activePlans: readonly DuesPlan[],
  fallbackUrl: string,
): PublicCheckoutButton[] {
  const validPlans = activePlans.filter(
    (plan) => plan.is_active && plan.base_checkout_url.trim() !== '',
  );

  if (validPlans.length === 0) {
    return [{ key: 'default', label: 'Pay Dues', url: fallbackUrl }];
  }

  const uniqueUrls = new Set(
    validPlans.map((plan) => plan.base_checkout_url.trim()),
  );

  if (uniqueUrls.size === 1) {
    return [
      {
        key: validPlans[0].id,
        label: 'Pay Dues',
        url: validPlans[0].base_checkout_url.trim(),
      },
    ];
  }

  return validPlans.map((plan) => ({
    key: plan.id,
    label: `Pay Dues — ${plan.name}`,
    url: plan.base_checkout_url.trim(),
  }));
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
    return { duesRequired, activePlans: [] };
  }

  const encodedTermId = encodeURIComponent(activeTermId);
  const plansRes = await fetch(
    `${supabaseUrl}/rest/v1/dues_plans?select=id,term_id,name,coverage,base_checkout_url,is_active,sort_order&term_id=eq.${encodedTermId}&is_active=eq.true&order=sort_order.asc,created_at.asc`,
    { method: 'GET', headers },
  );

  let activePlans: DuesPlan[] = [];
  if (plansRes.ok) {
    const planRows = (await plansRes.json()) as Record<string, unknown>[];
    activePlans = planRows.map(normalizePlan);
  }

  return { duesRequired, activePlans };
}
