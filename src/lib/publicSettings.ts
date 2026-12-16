import type { DuesPlan, StoreItem } from '../types/database';
import { normalizeUncEmail } from './email';

const CHECK_IN_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '') ?? '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

export interface PublicCheckInConfig {
  duesRequired: boolean;
  activePlans: DuesPlan[];
  storeItems: StoreItem[];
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

function normalizeStoreItem(row: Record<string, unknown>): StoreItem {
  return {
    id: String(row.id),
    title: String(row.title),
    category: row.category === 'leotard' ? 'leotard' : 'merch',
    dueflow_url: String(row.dueflow_url),
    dueflow_listing_id:
      typeof row.dueflow_listing_id === 'string' &&
      row.dueflow_listing_id.trim() !== ''
        ? row.dueflow_listing_id.trim()
        : null,
    order_deadline:
      typeof row.order_deadline === 'string' &&
      row.order_deadline.trim() !== ''
        ? row.order_deadline.trim()
        : null,
    is_active: Boolean(row.is_active),
    sort_order: Number(row.sort_order ?? 0),
  };
}

/**
 * Formats a YYYY-MM-DD deadline string into e.g. "Order by Feb 15" in UTC
 * so it never shifts by a day across timezones.
 */
export function formatOrderDeadline(dateStr: string | null): string | null {
  if (!dateStr) {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) {
    return null;
  }
  const utcDate = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  if (Number.isNaN(utcDate.getTime())) {
    return null;
  }
  const formatted = utcDate.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  });
  return `Order by ${formatted}`;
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
      storeItems: [],
    };
  }

  const headers = getHeaders();
  const [settingsRes, storeRes] = await Promise.all([
    fetch(
      `${supabaseUrl}/rest/v1/settings?select=active_term_id,dues_required&id=eq.1&limit=1`,
      { method: 'GET', headers },
    ),
    fetch(
      `${supabaseUrl}/rest/v1/store_items?select=id,title,category,dueflow_url,dueflow_listing_id,order_deadline,is_active,sort_order&is_active=eq.true&order=sort_order.asc,created_at.asc`,
      { method: 'GET', headers },
    ),
  ]);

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

  let storeItems: StoreItem[] = [];
  if (storeRes.ok) {
    const storeRows = (await storeRes.json()) as Record<string, unknown>[];
    storeItems = storeRows.map(normalizeStoreItem);
  }

  if (!activeTermId) {
    return { duesRequired, activePlans: [], storeItems };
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

  return { duesRequired, activePlans, storeItems };
}

/**
 * Trims, lowercases, and normalizes UNC subdomain aliases
 * (`@email.unc.edu`, `@ad.unc.edu`, `@live.unc.edu`) to `@unc.edu`, ensuring
 * the input is a valid `@unc.edu` email address.
 */
export function validatePublicCheckInEmail(inputEmail: string): string {
  const normalized = normalizeUncEmail(inputEmail);
  if (!normalized) {
    throw new Error('Enter your @unc.edu email address.');
  }
  if (!CHECK_IN_EMAIL_REGEX.test(normalized) || !normalized.endsWith('@unc.edu')) {
    throw new Error('Please enter a valid @unc.edu email address.');
  }
  return normalized;
}

/**
 * Calls the narrowly scoped `check_in_status` Postgres RPC with the anon key.
 * Returns only the matching member's clearance status and active competition
 * roster entries—never exposes club member lists.
 */
export async function checkInStatus(
  inputEmail: string,
): Promise<import('../types/database').PublicCheckInStatusResult> {
  const normalized = validatePublicCheckInEmail(inputEmail);

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Club check-in service is not configured yet.');
  }

  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/check_in_status`, {
    method: 'POST',
    headers: {
      ...getHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ input_email: normalized }),
  });

  if (!response.ok) {
    throw new Error(`Unable to check status right now (${response.status}).`);
  }

  const payload = (await response.json()) as unknown;
  const row = (
    Array.isArray(payload) ? payload[0] : payload
  ) as Partial<import('../types/database').PublicCheckInStatusResult> | undefined;

  return {
    found: Boolean(row?.found),
    dse_status: typeof row?.dse_status === 'string' ? row.dse_status : null,
    dues_status:
      row?.dues_status === 'paid' ||
      row?.dues_status === 'unpaid' ||
      row?.dues_status === 'exempt'
        ? row.dues_status
        : null,
    dues_required: Boolean(row?.dues_required),
    is_active: Boolean(row?.is_active),
    competitions: Array.isArray(row?.competitions)
      ? (row.competitions as import('../types/database').PublicCompetitionStatus[])
      : [],
  };
}
