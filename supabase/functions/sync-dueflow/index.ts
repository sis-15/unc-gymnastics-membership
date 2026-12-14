import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  reconcileDueFlowPayments,
  type DueFlowPlanType,
  type MemberLookupRow,
} from './dueflow.ts';

const DUEFLOW_PAYMENTS_URL = 'https://api.dueflow.co/v1/payments';
const PAGE_LIMIT = 100;
const MAX_PAGES = 50;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

function getPairedAnnualTermId(termId: string): string | null {
  const match = /^(\d{4})-(FALL|SPRING)$/i.exec(termId.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const season = match[2].toUpperCase();
  return season === 'FALL' ? `${year + 1}-SPRING` : `${year - 1}-FALL`;
}

function extractPageItems(payload: unknown): unknown[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (typeof payload !== 'object' || payload === null) {
    return [];
  }
  const obj = payload as Record<string, unknown>;
  const candidates = [obj.data, obj.payments, obj.items, obj.results];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }
  return [];
}

function getNextPageTarget(
  payload: unknown,
  currentPage: number,
  itemsCount: number,
): { url?: string; cursor?: string; page?: number } | null {
  if (Array.isArray(payload)) {
    return itemsCount >= PAGE_LIMIT ? { page: currentPage + 1 } : null;
  }
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }

  const obj = payload as Record<string, unknown>;
  const links =
    typeof obj.links === 'object' && obj.links !== null
      ? (obj.links as Record<string, unknown>)
      : null;
  const meta =
    typeof obj.meta === 'object' && obj.meta !== null
      ? (obj.meta as Record<string, unknown>)
      : null;

  const nextUrl =
    typeof obj.next_url === 'string'
      ? obj.next_url
      : typeof obj.next === 'string'
        ? obj.next
        : typeof links?.next === 'string'
          ? links.next
          : null;

  if (nextUrl && nextUrl.startsWith('https://api.dueflow.co/')) {
    return { url: nextUrl };
  }

  const nextCursor =
    typeof obj.next_cursor === 'string'
      ? obj.next_cursor
      : typeof meta?.next_cursor === 'string'
        ? meta.next_cursor
        : null;

  if (nextCursor) {
    return { cursor: nextCursor };
  }

  const hasMore =
    obj.has_more === true ||
    meta?.has_more === true ||
    (typeof obj.total_pages === 'number' && currentPage < obj.total_pages) ||
    (typeof meta?.total_pages === 'number' && currentPage < meta.total_pages);

  if (hasMore) {
    return { page: currentPage + 1 };
  }

  return itemsCount >= PAGE_LIMIT ? { page: currentPage + 1 } : null;
}

async function fetchAllDueFlowPayments(token: string): Promise<unknown[]> {
  const allPayments: unknown[] = [];
  const seenIds = new Set<string>();

  let page = 1;
  let nextUrl: string | undefined;
  let cursor: string | undefined;

  for (let i = 0; i < MAX_PAGES; i += 1) {
    let requestUrl: string;
    if (nextUrl) {
      requestUrl = nextUrl;
    } else {
      const url = new URL(DUEFLOW_PAYMENTS_URL);
      url.searchParams.set('limit', String(PAGE_LIMIT));
      if (cursor) {
        url.searchParams.set('cursor', cursor);
      } else {
        url.searchParams.set('page', String(page));
      }
      requestUrl = url.toString();
    }

    const res = await fetch(requestUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(
        `DueFlow API error (${res.status}): ${text || res.statusText}`,
      );
    }

    const payload: unknown = await res.json();
    const items = extractPageItems(payload);
    if (items.length === 0) {
      break;
    }

    let addedOnPage = 0;
    for (const item of items) {
      if (
        typeof item === 'object' &&
        item !== null &&
        'id' in item &&
        (typeof (item as { id: unknown }).id === 'string' ||
          typeof (item as { id: unknown }).id === 'number')
      ) {
        const id = String((item as { id: string | number }).id);
        if (seenIds.has(id)) {
          continue;
        }
        seenIds.add(id);
      }
      allPayments.push(item);
      addedOnPage += 1;
    }

    if (addedOnPage === 0) {
      break;
    }

    const next = getNextPageTarget(payload, page, items.length);
    if (!next) {
      break;
    }

    nextUrl = next.url;
    cursor = next.cursor;
    page = next.page ?? page + 1;
  }

  return allPayments;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const dueflowToken = Deno.env.get('DUEFLOW_API_TOKEN');

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { error: 'Supabase environment variables are not configured' },
      500,
    );
  }

  if (!dueflowToken) {
    return jsonResponse(
      { error: 'DUEFLOW_API_TOKEN secret is not configured' },
      500,
    );
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) {
    return jsonResponse({ error: 'Missing Authorization bearer token' }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authData, error: authError } = await adminClient.auth.getUser(
    match[1],
  );
  if (authError || !authData.user) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  try {
    const [settingsRes, termsRes, membersRes, rawPayments] = await Promise.all([
      adminClient
        .from('settings')
        .select('active_term_id')
        .eq('id', 1)
        .single(),
      adminClient.from('terms').select('id'),
      adminClient.from('members').select('unc_email, payment_emails'),
      fetchAllDueFlowPayments(dueflowToken),
    ]);

    if (settingsRes.error || !settingsRes.data?.active_term_id) {
      throw new Error(
        `Failed to load active_term_id: ${settingsRes.error?.message ?? 'missing'}`,
      );
    }
    if (termsRes.error) {
      throw new Error(`Failed to load terms: ${termsRes.error.message}`);
    }
    if (membersRes.error) {
      throw new Error(`Failed to load members: ${membersRes.error.message}`);
    }

    const activeTermId: string = settingsRes.data.active_term_id;
    const existingTermIds = new Set(
      (termsRes.data ?? []).map((row) => String(row.id)),
    );
    const pairedAnnualTermId = getPairedAnnualTermId(activeTermId);
    const members = (membersRes.data ?? []) as MemberLookupRow[];

    const reconciled = reconcileDueFlowPayments(rawPayments, members);

    // Deduplicate by (unc_email, term_id) so Postgres upsert never hits a row twice
    const termUpsertMap = new Map<
      string,
      {
        unc_email: string;
        term_id: string;
        dues_status: 'paid';
        plan_type: DueFlowPlanType | null;
        amount_paid: number | null;
      }
    >();

    for (const matchItem of reconciled.matched) {
      const targetTerms = [activeTermId];
      if (
        matchItem.payment.plan_type === 'annual' &&
        pairedAnnualTermId &&
        existingTermIds.has(pairedAnnualTermId)
      ) {
        targetTerms.push(pairedAnnualTermId);
      }

      for (const termId of targetTerms) {
        const key = `${matchItem.unc_email}::${termId}`;
        termUpsertMap.set(key, {
          unc_email: matchItem.unc_email,
          term_id: termId,
          dues_status: 'paid',
          plan_type: matchItem.payment.plan_type,
          amount_paid: matchItem.payment.amount_paid,
        });
      }
    }

    const termRows = [...termUpsertMap.values()];
    if (termRows.length > 0) {
      const { error: upsertTermError } = await adminClient
        .from('term_memberships')
        .upsert(termRows, { onConflict: 'unc_email,term_id' });

      if (upsertTermError) {
        throw new Error(
          `Failed to upsert matched term memberships: ${upsertTermError.message}`,
        );
      }
    }

    // Deduplicate unmatched payments by dueflow_payment_id (omit resolved_member_email)
    const unmatchedMap = new Map<
      string,
      {
        dueflow_payment_id: string;
        payer_email: string;
        amount_paid: number | null;
        plan_type: DueFlowPlanType | null;
        paid_at: string;
      }
    >();
    for (const item of reconciled.unmatched) {
      unmatchedMap.set(item.dueflow_payment_id, item);
    }

    const unmatchedRows = [...unmatchedMap.values()];
    if (unmatchedRows.length > 0) {
      const { error: upsertUnmatchedError } = await adminClient
        .from('unmatched_payments')
        .upsert(unmatchedRows, { onConflict: 'dueflow_payment_id' });

      if (upsertUnmatchedError) {
        throw new Error(
          `Failed to upsert unmatched payments: ${upsertUnmatchedError.message}`,
        );
      }
    }

    return jsonResponse({
      processed: reconciled.processed,
      matched: reconciled.matched.length,
      unmatched: reconciled.unmatched.length,
      skipped: reconciled.skipped,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected DueFlow sync failure';
    return jsonResponse({ error: message }, 500);
  }
});
