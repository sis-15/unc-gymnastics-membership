import { createClient } from 'npm:@supabase/supabase-js@2';
import type {
  ActiveCompetitionRule,
  CompetitionPaymentUpgrade,
  CompetitionRosterLookupRow,
  MemberLookupRow,
  UnmatchedDueFlowPayment,
} from './dueflow.ts';
import {
  runDueFlowSync,
  type DueFlowSyncStore,
  type TermMembershipLookupRow,
  type TermMembershipUpsertRow,
} from './syncRunner.ts';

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

function createSupabaseSyncStore(
  adminClient: ReturnType<typeof createClient>,
): DueFlowSyncStore {
  return {
    async loadSyncState() {
      const [
        settingsRes,
        termsRes,
        membersRes,
        termMembershipsRes,
        competitionsRes,
        competitionMembersRes,
      ] = await Promise.all([
        adminClient
          .from('settings')
          .select('active_term_id')
          .eq('id', 1)
          .single(),
        adminClient.from('terms').select('id, start_date'),
        adminClient.from('members').select('unc_email, payment_emails'),
        adminClient
          .from('term_memberships')
          .select('unc_email, term_id, dues_status, dues_source'),
        adminClient
          .from('competitions')
          .select('id, term_id, name, dueflow_listing_id')
          .eq('is_active', true),
        adminClient
          .from('competition_members')
          .select('competition_id, unc_email, payment_status'),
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
      if (termMembershipsRes.error) {
        throw new Error(
          `Failed to load term memberships: ${termMembershipsRes.error.message}`,
        );
      }
      if (competitionsRes.error) {
        throw new Error(
          `Failed to load competitions: ${competitionsRes.error.message}`,
        );
      }
      if (competitionMembersRes.error) {
        throw new Error(
          `Failed to load competition members: ${competitionMembersRes.error.message}`,
        );
      }

      return {
        activeTermId: String(settingsRes.data.active_term_id),
        terms: (termsRes.data ?? []) as Array<{
          id: string;
          start_date?: string | null;
        }>,
        members: (membersRes.data ?? []) as MemberLookupRow[],
        termMemberships: (termMembershipsRes.data ??
          []) as TermMembershipLookupRow[],
        activeCompetitions: (competitionsRes.data ?? []) as Array<
          ActiveCompetitionRule & { term_id: string }
        >,
        competitionMembers: (competitionMembersRes.data ??
          []) as CompetitionRosterLookupRow[],
      };
    },

    async upsertTermMemberships(rows: TermMembershipUpsertRow[]) {
      const { error } = await adminClient
        .from('term_memberships')
        .upsert(rows, { onConflict: 'unc_email,term_id' });

      if (error) {
        throw new Error(
          `Failed to upsert matched term memberships: ${error.message}`,
        );
      }
    },

    async upsertUnmatchedPayments(rows: UnmatchedDueFlowPayment[]) {
      const { error } = await adminClient
        .from('unmatched_payments')
        .upsert(rows, { onConflict: 'dueflow_payment_id' });

      if (error) {
        throw new Error(
          `Failed to upsert unmatched payments: ${error.message}`,
        );
      }
    },

    async upgradeCompetitionMembers(updates: CompetitionPaymentUpgrade[]) {
      // Never downgrade paid/waived: guard with `.eq('payment_status', 'unpaid')`
      for (const upgrade of updates) {
        const { error } = await adminClient
          .from('competition_members')
          .update({
            payment_status: 'paid',
            amount_paid: upgrade.amount_paid,
          })
          .eq('competition_id', upgrade.competition_id)
          .eq('unc_email', upgrade.unc_email)
          .eq('payment_status', 'unpaid');

        if (error) {
          throw new Error(
            `Failed to update competition payment status: ${error.message}`,
          );
        }
      }
    },

    async markDueFlowSyncCompleted(syncedAtIso: string) {
      const { error } = await adminClient
        .from('settings')
        .update({ last_dueflow_sync_at: syncedAtIso })
        .eq('id', 1);

      if (error) {
        throw new Error(
          `Failed to update last_dueflow_sync_at: ${error.message}`,
        );
      }
    },
  };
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
    const store = createSupabaseSyncStore(adminClient);
    const result = await runDueFlowSync(store, dueflowToken);
    return jsonResponse(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected DueFlow sync failure';
    return jsonResponse({ error: message }, 500);
  }
});
