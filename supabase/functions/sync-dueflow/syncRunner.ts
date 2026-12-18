import {
  buildDueFlowMemberEmailMap,
  reconcileDueFlowAll,
  type ActiveCompetitionRule,
  type CompetitionPaymentUpgrade,
  type CompetitionRosterLookupRow,
  type DueFlowPlanType,
  type MemberLookupRow,
  type UnmatchedDueFlowPayment,
} from './dueflow.ts';
import { normalizeUncEmail } from './email.ts';

export const DUEFLOW_PAYMENTS_URL = 'https://api.dueflow.co/v1/payments';
export const DUEFLOW_STORE_ORDERS_URL = 'https://api.dueflow.co/v1/store/orders';
export const DUEFLOW_MEMBERS_URL = 'https://api.dueflow.co/v1/members';
const MAX_PAGES = 50;

export type DuesSource = 'dueflow' | 'full_year' | 'exec' | 'manual';

export interface TermMembershipLookupRow {
  unc_email: string;
  term_id: string;
  dues_status: string;
  dues_source?: DuesSource | null;
}

export interface TermMembershipUpsertRow {
  unc_email: string;
  term_id: string;
  dues_status: 'paid';
  dues_source: DuesSource | null;
  plan_type: DueFlowPlanType | null;
  amount_paid: number | null;
}

export interface DueFlowSyncState {
  activeTermId: string;
  terms: Array<{ id: string; start_date?: string | null }>;
  members: MemberLookupRow[];
  termMemberships?: TermMembershipLookupRow[];
  activeCompetitions: Array<ActiveCompetitionRule & { term_id: string }>;
  competitionMembers: CompetitionRosterLookupRow[];
}

export interface DueFlowSyncStore {
  loadSyncState(): Promise<DueFlowSyncState>;
  upsertTermMemberships(rows: TermMembershipUpsertRow[]): Promise<void>;
  upsertUnmatchedPayments(rows: UnmatchedDueFlowPayment[]): Promise<void>;
  upgradeCompetitionMembers(updates: CompetitionPaymentUpgrade[]): Promise<void>;
  markDueFlowSyncCompleted(syncedAtIso: string): Promise<void>;
}

export interface DueFlowSyncResult {
  processed: number;
  matched: number;
  unmatched: number;
  competitionMatched: number;
  skipped: number;
}

interface DueFlowCursorPage {
  data?: unknown[];
  hasMore?: boolean;
  nextCursor?: string | null;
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

/**
 * Fetches all cursor-paginated records from a DueFlow v1 endpoint using
 * `?cursor=<nextCursor>` while `hasMore === true`.
 */
export async function fetchPaginatedDueFlowEndpoint(
  baseUrl: string,
  token: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<unknown[]> {
  const records: unknown[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(baseUrl);
    if (cursor) {
      url.searchParams.set('cursor', cursor);
    }

    const res = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const detail = text.trim() || res.statusText || 'Request failed';
      throw new Error(
        `DueFlow API error (${res.status} ${url.pathname}): ${detail}`,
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

/**
 * Orchestrates full DueFlow sync: fetches `/v1/payments`, `/v1/store/orders`, and
 * `/v1/members` before writing any reconciled changes through `store`.
 */
export async function runDueFlowSync(
  store: DueFlowSyncStore,
  dueflowToken: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<DueFlowSyncResult> {
  const [
    state,
    rawDueFlowPayments,
    rawDueFlowStoreOrders,
    rawDueFlowMembers,
  ] = await Promise.all([
    store.loadSyncState(),
    fetchPaginatedDueFlowEndpoint(DUEFLOW_PAYMENTS_URL, dueflowToken, fetchImpl),
    fetchPaginatedDueFlowEndpoint(
      DUEFLOW_STORE_ORDERS_URL,
      dueflowToken,
      fetchImpl,
    ),
    fetchPaginatedDueFlowEndpoint(DUEFLOW_MEMBERS_URL, dueflowToken, fetchImpl),
  ]);

  const activeTermId = state.activeTermId;
  const existingTermIds = new Set(state.terms.map((row) => String(row.id)));
  const activeTerm = state.terms.find((row) => row.id === activeTermId);
  const activeTermStartDate =
    typeof activeTerm?.start_date === 'string' &&
    activeTerm.start_date.trim() !== ''
      ? activeTerm.start_date.trim()
      : null;

  const pairedAnnualTermId = getPairedAnnualTermId(activeTermId);
  const memberEmailsById = buildDueFlowMemberEmailMap(rawDueFlowMembers);
  const activeCompetitions: ActiveCompetitionRule[] = state.activeCompetitions
    .filter((comp) => comp.term_id === activeTermId)
    .map((comp) => ({
      id: comp.id,
      name: comp.name,
      dueflow_listing_id: comp.dueflow_listing_id,
    }));

  const reconciled = reconcileDueFlowAll(
    rawDueFlowPayments,
    rawDueFlowStoreOrders,
    state.members,
    {
      memberEmailsById,
      termStartDate: activeTermStartDate,
      activeCompetitions,
      competitionMembers: state.competitionMembers,
    },
  );

  const existingMembershipMap = new Map<string, TermMembershipLookupRow>();
  for (const row of state.termMemberships ?? []) {
    const email = normalizeUncEmail(row.unc_email);
    if (email) {
      existingMembershipMap.set(`${email}::${row.term_id}`, row);
    }
  }

  // Deduplicate by (unc_email, term_id) so Postgres upsert never hits a row twice
  const termUpsertMap = new Map<string, TermMembershipUpsertRow>();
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
      const lookupKey = `${normalizeUncEmail(matchItem.unc_email)}::${termId}`;
      const existing = existingMembershipMap.get(lookupKey);
      const duesSource: DuesSource | null =
        existing?.dues_status === 'paid'
          ? (existing.dues_source ?? null)
          : 'dueflow';

      const key = `${matchItem.unc_email}::${termId}`;
      termUpsertMap.set(key, {
        unc_email: matchItem.unc_email,
        term_id: termId,
        dues_status: 'paid',
        dues_source: duesSource,
        plan_type: matchItem.payment.plan_type,
        amount_paid: matchItem.payment.amount_paid,
      });
    }
  }

  const termRows = [...termUpsertMap.values()];
  if (termRows.length > 0) {
    await store.upsertTermMemberships(termRows);
  }

  // Deduplicate unmatched payments by dueflow_payment_id
  const unmatchedMap = new Map<string, UnmatchedDueFlowPayment>();
  for (const item of reconciled.unmatched) {
    unmatchedMap.set(item.dueflow_payment_id, item);
  }

  const unmatchedRows = [...unmatchedMap.values()];
  if (unmatchedRows.length > 0) {
    await store.upsertUnmatchedPayments(unmatchedRows);
  }

  if (reconciled.competitionUpdates.length > 0) {
    await store.upgradeCompetitionMembers(reconciled.competitionUpdates);
  }

  await store.markDueFlowSyncCompleted(new Date().toISOString());

  return {
    processed: reconciled.processed,
    matched: reconciled.matched.length + reconciled.competitionMatched,
    unmatched: reconciled.unmatched.length,
    competitionMatched: reconciled.competitionMatched,
    skipped: reconciled.skipped,
  };
}
