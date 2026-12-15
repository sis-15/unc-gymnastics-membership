import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  buildDueFlowMemberEmailMap,
  reconcileDueFlowAll,
  type DueFlowPlanType,
  type MemberLookupRow,
} from './dueflow.ts';

const DUEFLOW_PAYMENTS_URL = 'https://api.dueflow.co/v1/payments';
const DUEFLOW_STORE_ORDERS_URL = 'https://api.dueflow.co/v1/store/orders';
const DUEFLOW_MEMBERS_URL = 'https://api.dueflow.co/v1/members';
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

interface DueFlowCursorPage {
  data?: unknown[];
  hasMore?: boolean;
  nextCursor?: string | null;
}

async function fetchPaginatedDueFlowEndpoint(
  baseUrl: string,
  token: string,
): Promise<unknown[]> {
  const records: unknown[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(baseUrl);
    if (cursor) {
      url.searchParams.set('cursor', cursor);
    }

    const res = await fetch(url.toString(), {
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

    const payload = (await res.json()) as DueFlowCursorPage | unknown[];
    const items = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.data)
        ? payload.data
        : [];

    records.push(...items);

    const hasMore = !Array.isArray(payload) && payload?.hasMore === true;
    const nextCursor =
      !Array.isArray(payload) &&
      typeof payload?.nextCursor === 'string' &&
      payload.nextCursor.trim().length > 0
        ? payload.nextCursor.trim()
        : null;

    if (!hasMore || !nextCursor || nextCursor === cursor) {
      break;
    }

    cursor = nextCursor;
  }

  return records;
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
    const [
      settingsRes,
      termsRes,
      membersRes,
      rawDueFlowPayments,
      rawDueFlowStoreOrders,
      rawDueFlowMembers,
    ] = await Promise.all([
      adminClient
        .from('settings')
        .select('active_term_id')
        .eq('id', 1)
        .single(),
      adminClient.from('terms').select('id, start_date'),
      adminClient.from('members').select('unc_email, payment_emails'),
      fetchPaginatedDueFlowEndpoint(DUEFLOW_PAYMENTS_URL, dueflowToken),
      fetchPaginatedDueFlowEndpoint(DUEFLOW_STORE_ORDERS_URL, dueflowToken),
      fetchPaginatedDueFlowEndpoint(DUEFLOW_MEMBERS_URL, dueflowToken),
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
    const termRowsFromDb = (termsRes.data ?? []) as Array<{
      id: string;
      start_date?: string | null;
    }>;
    const existingTermIds = new Set(termRowsFromDb.map((row) => String(row.id)));
    const activeTerm = termRowsFromDb.find((row) => row.id === activeTermId);
    const activeTermStartDate =
      typeof activeTerm?.start_date === 'string' &&
      activeTerm.start_date.trim() !== ''
        ? activeTerm.start_date.trim()
        : null;

    const pairedAnnualTermId = getPairedAnnualTermId(activeTermId);
    const members = (membersRes.data ?? []) as MemberLookupRow[];
    const memberEmailsById = buildDueFlowMemberEmailMap(rawDueFlowMembers);

    const reconciled = reconcileDueFlowAll(
      rawDueFlowPayments,
      rawDueFlowStoreOrders,
      members,
      {
        memberEmailsById,
        termStartDate: activeTermStartDate,
      },
    );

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
