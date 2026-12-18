import type {
  ComplianceSource,
  ParseWarning,
} from '../parser/ComplianceSource';
import {
  diffRoster,
  type MissingFromImportRecord,
  type RosterStatusChange,
} from '../parser/diffRoster';
import { DsePasteSource } from '../parser/dsePasteParser';
import type {
  AppSettings,
  Competition,
  CompetitionMember,
  CompetitionPaymentStatus,
  CurrentTermMembership,
  DuesPlan,
  DuesSource,
  DuesStatus,
  ImportLog,
  InviteChannel,
  MemberAuditLogEntry,
  PlanType,
  StoreItem,
  StoreItemCategory,
  Term,
  UnmatchedPayment,
} from '../types/database';
import {
  extractRevertPayload,
  planSpringRollover,
  type RolloverSourceRow,
  type SpringRolloverPlan,
} from './adminWorkflows';
import type { CsvImportPlan } from './csvImport';
import {
  prepareManualMemberInput,
  type ManualMemberInput,
} from './dashboardMetrics';
import { normalizeUncEmail } from './email';
import { requireSupabase } from './supabase';

const EMAIL_VALIDATION_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ClubMemberOption {
  unc_email: string;
  name: string;
}

export interface DashboardData {
  settings: AppSettings;
  members: CurrentTermMembership[];
  clubMembers: ClubMemberOption[];
  lastImport: ImportLog | null;
  unmatchedPayments: UnmatchedPayment[];
  terms: Term[];
  duesPlans: DuesPlan[];
  storeItems: StoreItem[];
  competitions: Competition[];
  competitionMembers: CompetitionMember[];
}

export interface CompetitionInput {
  term_id: string;
  name: string;
  event_date: string;
  dueflow_url: string | null;
  dueflow_listing_id: string | null;
  is_active: boolean;
}

export interface StoreItemInput {
  title: string;
  category: StoreItemCategory;
  dueflow_url: string;
  dueflow_listing_id: string | null;
  order_deadline: string | null;
  is_active: boolean;
  sort_order: number;
}

export interface CreateTermInput {
  id: string;
  name: string;
  academic_year: string | null;
  start_date: string | null;
}

export interface UpdateTermInput {
  name: string;
  academic_year: string | null;
  start_date: string | null;
}

export interface DuesPlanInput {
  term_id: string;
  name: string;
  coverage: PlanType;
  base_checkout_url: string;
  is_active: boolean;
  sort_order: number;
}

export interface DueFlowSyncSummary {
  processed: number;
  matched: number;
  unmatched: number;
  competitionMatched?: number;
  skipped: number;
}

export interface DseImportSummary {
  applied: boolean;
  processed: number;
  added: number;
  updated: number;
  duplicates: number;
  statusChanges: RosterStatusChange[];
  missingFromImport: MissingFromImportRecord[];
  warnings: ParseWarning[];
}

function normalizeDuesPlanRow(row: Record<string, unknown>): DuesPlan {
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

function normalizeStoreItemRow(row: Record<string, unknown>): StoreItem {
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

export async function fetchDashboardData(): Promise<DashboardData> {
  const supabase = requireSupabase();

  const [
    settingsRes,
    membersRes,
    clubMembersRes,
    importLogRes,
    unmatchedRes,
    termsRes,
    plansRes,
    storeRes,
    competitionsRes,
    competitionMembersRes,
  ] = await Promise.all([
    supabase
      .from('settings')
      .select(
        'id, active_term_id, dues_required, last_dse_import_at, last_dueflow_sync_at',
      )
      .eq('id', 1)
      .single(),
    supabase
      .from('current_term_memberships')
      .select(
        'id, unc_email, name, payment_emails, member_created_at, term_id, dse_status, dues_status, dues_source, plan_type, amount_paid, last_dse_sync, dues_required, is_active, groupme_invited, teamreach_invited',
      )
      .order('name', { ascending: true }),
    supabase
      .from('members')
      .select('unc_email, name')
      .order('name', { ascending: true }),
    supabase
      .from('import_logs')
      .select(
        'id, imported_by, created_at, records_processed, new_members, updated_members, status_changes',
      )
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('unmatched_payments')
      .select(
        'id, dueflow_payment_id, payer_email, amount_paid, plan_type, paid_at, resolved_member_email, created_at',
      )
      .is('resolved_member_email', null)
      .order('paid_at', { ascending: false }),
    supabase
      .from('terms')
      .select('id, name, academic_year, start_date, is_active')
      .order('start_date', { ascending: false, nullsFirst: false })
      .order('id', { ascending: false }),
    supabase
      .from('dues_plans')
      .select(
        'id, term_id, name, coverage, base_checkout_url, is_active, sort_order',
      )
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('store_items')
      .select(
        'id, title, category, dueflow_url, dueflow_listing_id, order_deadline, is_active, sort_order',
      )
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('competitions')
      .select(
        'id, term_id, name, location, event_date, registration_deadline, dueflow_url, dueflow_listing_id, is_active',
      )
      .order('event_date', { ascending: true })
      .order('name', { ascending: true }),
    supabase
      .from('competition_members')
      .select(
        'id, competition_id, unc_email, payment_status, amount_paid, events, notes',
      )
      .order('unc_email', { ascending: true }),
  ]);

  if (settingsRes.error) {
    throw new Error(`Failed to load settings: ${settingsRes.error.message}`);
  }
  if (membersRes.error) {
    throw new Error(`Failed to load members: ${membersRes.error.message}`);
  }
  if (clubMembersRes.error) {
    throw new Error(
      `Failed to load club members: ${clubMembersRes.error.message}`,
    );
  }
  if (importLogRes.error) {
    throw new Error(`Failed to load import logs: ${importLogRes.error.message}`);
  }
  if (unmatchedRes.error) {
    throw new Error(
      `Failed to load unmatched payments: ${unmatchedRes.error.message}`,
    );
  }
  if (termsRes.error) {
    throw new Error(`Failed to load terms: ${termsRes.error.message}`);
  }
  if (plansRes.error) {
    throw new Error(`Failed to load dues plans: ${plansRes.error.message}`);
  }
  if (storeRes.error) {
    throw new Error(`Failed to load store items: ${storeRes.error.message}`);
  }
  if (competitionsRes.error) {
    throw new Error(
      `Failed to load competitions: ${competitionsRes.error.message}`,
    );
  }
  if (competitionMembersRes.error) {
    throw new Error(
      `Failed to load competition roster: ${competitionMembersRes.error.message}`,
    );
  }

  const clubMembers = (clubMembersRes.data ?? []) as ClubMemberOption[];
  const nameByEmail = new Map(
    clubMembers.map((m) => [m.unc_email.trim().toLowerCase(), m.name]),
  );

  const competitionMembers = (
    (competitionMembersRes.data ?? []) as CompetitionMember[]
  ).map((row) => ({
    ...row,
    member_name: nameByEmail.get(row.unc_email.trim().toLowerCase()) ?? '',
  }));

  return {
    settings: settingsRes.data as AppSettings,
    members: (membersRes.data ?? []) as CurrentTermMembership[],
    clubMembers,
    lastImport: (importLogRes.data as ImportLog | null) ?? null,
    unmatchedPayments: (unmatchedRes.data ?? []) as UnmatchedPayment[],
    terms: (termsRes.data ?? []) as Term[],
    duesPlans: ((plansRes.data ?? []) as Record<string, unknown>[]).map(
      normalizeDuesPlanRow,
    ),
    storeItems: ((storeRes.data ?? []) as Record<string, unknown>[]).map(
      normalizeStoreItemRow,
    ),
    competitions: (competitionsRes.data ?? []) as Competition[],
    competitionMembers,
  };
}

export async function updateDuesRequired(duesRequired: boolean): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from('settings')
    .update({ dues_required: duesRequired })
    .eq('id', 1);

  if (error) {
    throw new Error(`Failed to update dues setting: ${error.message}`);
  }
}

export async function updateMemberDuesStatus(
  uncEmail: string,
  termId: string,
  duesStatus: DuesStatus,
  duesSource?: DuesSource | null,
): Promise<void> {
  const supabase = requireSupabase();
  const nextSource: DuesSource | null =
    duesStatus === 'paid' ? (duesSource ?? 'manual') : null;

  const { error } = await supabase
    .from('term_memberships')
    .update({ dues_status: duesStatus, dues_source: nextSource })
    .eq('unc_email', uncEmail)
    .eq('term_id', termId);

  if (error) {
    throw new Error(`Failed to update dues status: ${error.message}`);
  }
}

export async function updateMemberDuesSource(
  uncEmail: string,
  termId: string,
  duesSource: DuesSource,
): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from('term_memberships')
    .update({ dues_source: duesSource })
    .eq('unc_email', uncEmail)
    .eq('term_id', termId);

  if (error) {
    throw new Error(`Failed to update dues source: ${error.message}`);
  }
}

export async function updateMemberInviteStatus(
  uncEmail: string,
  termId: string,
  field: InviteChannel,
  invited: boolean,
): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from('term_memberships')
    .update({ [field]: invited })
    .eq('unc_email', uncEmail)
    .eq('term_id', termId);

  if (error) {
    throw new Error(`Failed to update invite status: ${error.message}`);
  }
}

export async function addManualMember(
  termId: string,
  input: ManualMemberInput,
): Promise<void> {
  const payload = prepareManualMemberInput(input);
  const supabase = requireSupabase();

  const { error: memberError } = await supabase
    .from('members')
    .upsert(
      { unc_email: payload.unc_email, name: payload.name },
      { onConflict: 'unc_email' },
    );

  if (memberError) {
    throw new Error(`Failed to save member profile: ${memberError.message}`);
  }

  const { error: membershipError } = await supabase
    .from('term_memberships')
    .upsert(
      {
        unc_email: payload.unc_email,
        term_id: termId,
        dse_status: payload.dse_status,
        dues_status: payload.dues_status,
        dues_source: payload.dues_source,
      },
      { onConflict: 'unc_email,term_id' },
    );

  if (membershipError) {
    throw new Error(
      `Failed to save term membership: ${membershipError.message}`,
    );
  }
}

export async function addMemberPaymentEmail(
  uncEmail: string,
  currentPaymentEmails: readonly string[],
  rawEmail: string,
): Promise<void> {
  const normalized = normalizeUncEmail(rawEmail);
  if (!EMAIL_VALIDATION_REGEX.test(normalized)) {
    throw new Error('Please enter a valid email address.');
  }
  if (normalized === normalizeUncEmail(uncEmail)) {
    throw new Error('Primary UNC email is already linked automatically.');
  }
  if (
    currentPaymentEmails.some(
      (existing) => normalizeUncEmail(existing) === normalized,
    )
  ) {
    throw new Error('That payment email is already linked to this member.');
  }

  const supabase = requireSupabase();
  const nextEmails = [...currentPaymentEmails, normalized];
  const { error } = await supabase
    .from('members')
    .update({ payment_emails: nextEmails })
    .eq('unc_email', uncEmail);

  if (error) {
    throw new Error(`Failed to link payment email: ${error.message}`);
  }
}

export async function removeMemberPaymentEmail(
  uncEmail: string,
  currentPaymentEmails: readonly string[],
  emailToRemove: string,
): Promise<void> {
  const supabase = requireSupabase();
  const nextEmails = currentPaymentEmails.filter(
    (email) => email !== emailToRemove,
  );
  const { error } = await supabase
    .from('members')
    .update({ payment_emails: nextEmails })
    .eq('unc_email', uncEmail);

  if (error) {
    throw new Error(`Failed to remove payment email: ${error.message}`);
  }
}

export async function importDseRoster(
  rawInput: string,
  activeTermId: string,
  existingMembers: readonly CurrentTermMembership[],
  complianceSource: ComplianceSource = new DsePasteSource(),
): Promise<DseImportSummary> {
  const parseResult = complianceSource.parse(rawInput);

  if (parseResult.records.length === 0) {
    return {
      applied: false,
      processed: 0,
      added: 0,
      updated: 0,
      duplicates: parseResult.duplicates,
      statusChanges: [],
      missingFromImport: [],
      warnings: parseResult.warnings,
    };
  }

  const supabase = requireSupabase();
  const diff = diffRoster(parseResult.records, existingMembers);
  const syncTimestamp = new Date().toISOString();

  // 1. Upsert core member records (omitting payment_emails preserves existing links)
  const memberRows = parseResult.records.map((record) => ({
    unc_email: record.unc_email,
    name: record.name,
  }));

  const { error: membersError } = await supabase
    .from('members')
    .upsert(memberRows, { onConflict: 'unc_email' });

  if (membersError) {
    throw new Error(`Failed to upsert members: ${membersError.message}`);
  }

  // 2. Upsert per-term DSE state (omitting dues_status preserves existing payment state)
  const termMembershipRows = parseResult.records.map((record) => ({
    unc_email: record.unc_email,
    term_id: activeTermId,
    dse_status: record.dse_status,
    last_dse_sync: syncTimestamp,
  }));

  const { error: termMembershipsError } = await supabase
    .from('term_memberships')
    .upsert(termMembershipRows, { onConflict: 'unc_email,term_id' });

  if (termMembershipsError) {
    throw new Error(
      `Failed to upsert term memberships: ${termMembershipsError.message}`,
    );
  }

  // 3. Flag members absent from this import as `not_present` (never delete)
  const newlyMissingEmails = diff.missingFromImport
    .filter((record) => record.previous_status !== 'not_present')
    .map((record) => record.unc_email);

  if (newlyMissingEmails.length > 0) {
    const { error: missingError } = await supabase
      .from('term_memberships')
      .update({ dse_status: 'not_present' })
      .eq('term_id', activeTermId)
      .in('unc_email', newlyMissingEmails);

    if (missingError) {
      throw new Error(
        `Failed to flag missing members: ${missingError.message}`,
      );
    }
  }

  // 4. Record import summary in audit log and stamp settings.last_dse_import_at
  const [{ error: logError }, { error: settingsSyncError }] = await Promise.all([
    supabase.from('import_logs').insert({
      records_processed: parseResult.records.length,
      new_members: diff.toInsert.length,
      updated_members: diff.toUpdate.length,
      status_changes: diff.statusChanges.length,
    }),
    supabase
      .from('settings')
      .update({ last_dse_import_at: syncTimestamp })
      .eq('id', 1),
  ]);

  if (logError) {
    throw new Error(`Failed to write import log: ${logError.message}`);
  }
  if (settingsSyncError) {
    throw new Error(
      `Failed to update last DSE import timestamp: ${settingsSyncError.message}`,
    );
  }

  return {
    applied: true,
    processed: parseResult.records.length,
    added: diff.toInsert.length,
    updated: diff.toUpdate.length,
    duplicates: parseResult.duplicates,
    statusChanges: diff.statusChanges,
    missingFromImport: diff.missingFromImport,
    warnings: parseResult.warnings,
  };
}

export async function invokeDueFlowSync(): Promise<DueFlowSyncSummary> {
  const supabase = requireSupabase();
  const { data, error } =
    await supabase.functions.invoke<DueFlowSyncSummary>('sync-dueflow');

  if (error) {
    let detail = error.message;
    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === 'function') {
      try {
        const body = (await context.json()) as { error?: string };
        if (body?.error) {
          detail = body.error;
        }
      } catch {
        // Ignore non-JSON error body
      }
    }

    throw new Error(
      `DueFlow sync failed (${detail}). Make sure the sync-dueflow Edge Function is deployed and DUEFLOW_API_TOKEN is set.`,
    );
  }

  if (!data) {
    throw new Error('DueFlow sync returned an empty response.');
  }

  return data;
}

export async function resolveUnmatchedPayment(
  payment: UnmatchedPayment,
  member: CurrentTermMembership,
  activeTermId: string,
): Promise<void> {
  const supabase = requireSupabase();
  const normalizedPayerEmail = normalizeUncEmail(payment.payer_email);

  // 1. Append payer_email to members.payment_emails if not already linked
  if (
    normalizedPayerEmail &&
    normalizedPayerEmail !== normalizeUncEmail(member.unc_email) &&
    !member.payment_emails.some(
      (existing) => normalizeUncEmail(existing) === normalizedPayerEmail,
    )
  ) {
    const { error: memberError } = await supabase
      .from('members')
      .update({
        payment_emails: [...member.payment_emails, normalizedPayerEmail],
      })
      .eq('unc_email', member.unc_email);

    if (memberError) {
      throw new Error(
        `Failed to link payment email to member: ${memberError.message}`,
      );
    }
  }

  // 2. Mark member's current term dues as paid from DueFlow
  const membershipUpdate: {
    dues_status: 'paid';
    dues_source: DuesSource;
    plan_type?: 'semester' | 'annual';
    amount_paid?: number;
  } = {
    dues_status: 'paid',
    dues_source: 'dueflow',
  };
  if (payment.plan_type) {
    membershipUpdate.plan_type = payment.plan_type;
  }
  if (payment.amount_paid !== null) {
    membershipUpdate.amount_paid = payment.amount_paid;
  }

  const { error: membershipError } = await supabase
    .from('term_memberships')
    .update(membershipUpdate)
    .eq('unc_email', member.unc_email)
    .eq('term_id', activeTermId);

  if (membershipError) {
    throw new Error(
      `Failed to update member dues status: ${membershipError.message}`,
    );
  }

  // 3. Mark unmatched payment as resolved
  const { error: resolveError } = await supabase
    .from('unmatched_payments')
    .update({ resolved_member_email: member.unc_email })
    .eq('id', payment.id);

  if (resolveError) {
    throw new Error(
      `Failed to mark payment resolved: ${resolveError.message}`,
    );
  }
}

export async function createTerm(input: CreateTermInput): Promise<void> {
  const supabase = requireSupabase();
  const id = input.id.trim().toUpperCase();
  const name = input.name.trim();
  const academicYear = input.academic_year?.trim() || null;
  const startDate = input.start_date?.trim() || null;

  if (!id || !name) {
    throw new Error('Term ID and Name are required.');
  }

  const { error } = await supabase.from('terms').insert({
    id,
    name,
    academic_year: academicYear,
    start_date: startDate,
    is_active: false,
  });

  if (error) {
    throw new Error(`Failed to create term: ${error.message}`);
  }
}

export async function updateTerm(
  termId: string,
  input: UpdateTermInput,
): Promise<void> {
  const supabase = requireSupabase();
  const name = input.name.trim();
  if (!name) {
    throw new Error('Term name is required.');
  }

  const { error } = await supabase
    .from('terms')
    .update({
      name,
      academic_year: input.academic_year?.trim() || null,
      start_date: input.start_date?.trim() || null,
    })
    .eq('id', termId);

  if (error) {
    throw new Error(`Failed to update term: ${error.message}`);
  }
}

export async function setActiveTerm(termId: string): Promise<void> {
  const supabase = requireSupabase();

  const { error: settingsError } = await supabase
    .from('settings')
    .update({ active_term_id: termId })
    .eq('id', 1);

  if (settingsError) {
    throw new Error(
      `Failed to switch active term: ${settingsError.message}`,
    );
  }

  const { error: activateError } = await supabase
    .from('terms')
    .update({ is_active: true })
    .eq('id', termId);

  if (activateError) {
    throw new Error(`Failed to activate term: ${activateError.message}`);
  }

  const { error: deactivateError } = await supabase
    .from('terms')
    .update({ is_active: false })
    .neq('id', termId);

  if (deactivateError) {
    throw new Error(
      `Failed to deactivate previous terms: ${deactivateError.message}`,
    );
  }
}

export async function createDuesPlan(input: DuesPlanInput): Promise<void> {
  const supabase = requireSupabase();
  const name = input.name.trim();
  const checkoutUrl = input.base_checkout_url.trim();
  if (!name || !checkoutUrl) {
    throw new Error('Plan name and Checkout URL are required.');
  }

  const { error } = await supabase.from('dues_plans').insert({
    term_id: input.term_id,
    name,
    coverage: input.coverage,
    base_checkout_url: checkoutUrl,
    is_active: input.is_active,
    sort_order: input.sort_order,
  });

  if (error) {
    throw new Error(`Failed to create dues link: ${error.message}`);
  }
}

export async function updateDuesPlan(
  planId: string,
  input: Partial<DuesPlanInput>,
): Promise<void> {
  const supabase = requireSupabase();
  const payload: Record<string, unknown> = { ...input };
  if (typeof input.name === 'string') {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new Error('Plan name is required.');
    }
    payload.name = trimmedName;
  }
  if (typeof input.base_checkout_url === 'string') {
    const trimmedUrl = input.base_checkout_url.trim();
    if (!trimmedUrl) {
      throw new Error('Checkout URL is required.');
    }
    payload.base_checkout_url = trimmedUrl;
  }

  const { error } = await supabase
    .from('dues_plans')
    .update(payload)
    .eq('id', planId);

  if (error) {
    throw new Error(`Failed to update dues link: ${error.message}`);
  }
}

export async function deleteDuesPlan(planId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from('dues_plans')
    .delete()
    .eq('id', planId);

  if (error) {
    throw new Error(`Failed to delete dues plan: ${error.message}`);
  }
}

export async function createStoreItem(input: StoreItemInput): Promise<void> {
  const supabase = requireSupabase();
  const title = input.title.trim();
  const dueflowUrl = input.dueflow_url.trim();
  if (!title || !dueflowUrl) {
    throw new Error('Title and DueFlow URL are required.');
  }

  const { error } = await supabase.from('store_items').insert({
    title,
    category: input.category,
    dueflow_url: dueflowUrl,
    dueflow_listing_id: input.dueflow_listing_id?.trim() || null,
    order_deadline: input.order_deadline?.trim() || null,
    is_active: input.is_active,
    sort_order: input.sort_order,
  });

  if (error) {
    throw new Error(`Failed to create merch item: ${error.message}`);
  }
}

export async function updateStoreItem(
  itemId: string,
  input: Partial<StoreItemInput>,
): Promise<void> {
  const supabase = requireSupabase();
  const payload: Record<string, unknown> = { ...input };

  if (typeof input.title === 'string') {
    const trimmedTitle = input.title.trim();
    if (!trimmedTitle) {
      throw new Error('Title is required.');
    }
    payload.title = trimmedTitle;
  }
  if (typeof input.dueflow_url === 'string') {
    const trimmedUrl = input.dueflow_url.trim();
    if (!trimmedUrl) {
      throw new Error('DueFlow URL is required.');
    }
    payload.dueflow_url = trimmedUrl;
  }
  if (input.dueflow_listing_id !== undefined) {
    payload.dueflow_listing_id = input.dueflow_listing_id?.trim() || null;
  }
  if (input.order_deadline !== undefined) {
    payload.order_deadline = input.order_deadline?.trim() || null;
  }

  const { error } = await supabase
    .from('store_items')
    .update(payload)
    .eq('id', itemId);

  if (error) {
    throw new Error(`Failed to update merch item: ${error.message}`);
  }
}

export async function deleteStoreItem(itemId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from('store_items')
    .delete()
    .eq('id', itemId);

  if (error) {
    throw new Error(`Failed to delete merch item: ${error.message}`);
  }
}

export async function createCompetition(input: CompetitionInput): Promise<void> {
  const supabase = requireSupabase();
  const name = input.name.trim();
  const eventDate = input.event_date.trim();
  if (!name || !eventDate) {
    throw new Error('Meet name and event date are required.');
  }

  const { error } = await supabase.from('competitions').insert({
    term_id: input.term_id,
    name,
    event_date: eventDate,
    dueflow_url: input.dueflow_url?.trim() || null,
    dueflow_listing_id: input.dueflow_listing_id?.trim() || null,
    is_active: input.is_active,
  });

  if (error) {
    throw new Error(`Failed to create competition: ${error.message}`);
  }
}

export async function updateCompetition(
  competitionId: string,
  input: Partial<CompetitionInput>,
): Promise<void> {
  const supabase = requireSupabase();
  const payload: Record<string, unknown> = { ...input };

  if (typeof input.name === 'string') {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new Error('Meet name is required.');
    }
    payload.name = trimmedName;
  }
  if (typeof input.event_date === 'string') {
    const trimmedDate = input.event_date.trim();
    if (!trimmedDate) {
      throw new Error('Event date is required.');
    }
    payload.event_date = trimmedDate;
  }
  if (input.dueflow_url !== undefined) {
    payload.dueflow_url = input.dueflow_url?.trim() || null;
  }
  if (input.dueflow_listing_id !== undefined) {
    payload.dueflow_listing_id = input.dueflow_listing_id?.trim() || null;
  }

  const { error } = await supabase
    .from('competitions')
    .update(payload)
    .eq('id', competitionId);

  if (error) {
    throw new Error(`Failed to update competition: ${error.message}`);
  }
}

export async function deleteCompetition(competitionId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from('competitions')
    .delete()
    .eq('id', competitionId);

  if (error) {
    throw new Error(`Failed to delete competition: ${error.message}`);
  }
}

export async function addCompetitionMember(
  competitionId: string,
  uncEmail: string,
): Promise<void> {
  const supabase = requireSupabase();
  const normalizedEmail = uncEmail.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new Error('Select a member to add.');
  }

  const { error } = await supabase.from('competition_members').insert({
    competition_id: competitionId,
    unc_email: normalizedEmail,
    payment_status: 'unpaid',
  });

  if (error) {
    throw new Error(`Failed to add athlete to meet: ${error.message}`);
  }
}

export async function updateCompetitionMember(
  rosterId: string,
  input: {
    payment_status?: CompetitionPaymentStatus;
    notes?: string | null;
  },
): Promise<void> {
  const supabase = requireSupabase();
  const payload: Record<string, unknown> = { ...input };
  if (input.notes !== undefined) {
    payload.notes = input.notes?.trim() || null;
  }

  const { error } = await supabase
    .from('competition_members')
    .update(payload)
    .eq('id', rosterId);

  if (error) {
    throw new Error(`Failed to update athlete status: ${error.message}`);
  }
}

export async function removeCompetitionMember(rosterId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from('competition_members')
    .delete()
    .eq('id', rosterId);

  if (error) {
    throw new Error(`Failed to remove athlete from meet: ${error.message}`);
  }
}

export async function fetchMemberAuditHistory(
  termId: string,
  uncEmail: string,
): Promise<MemberAuditLogEntry[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from('member_audit_log')
    .select(
      'id, unc_email, term_id, action, changed_by, old_data, new_data, changed_at',
    )
    .eq('term_id', termId)
    .eq('unc_email', uncEmail)
    .order('changed_at', { ascending: false });

  if (error) {
    throw new Error(`Failed to load audit history: ${error.message}`);
  }

  return (data ?? []) as MemberAuditLogEntry[];
}

export async function revertMemberMembership(
  uncEmail: string,
  termId: string,
  oldData: Record<string, unknown> | null,
): Promise<void> {
  const payload = extractRevertPayload(oldData);
  if (!payload) {
    throw new Error(
      'Cannot revert: audit snapshot is missing required membership fields.',
    );
  }

  const supabase = requireSupabase();
  const { error } = await supabase
    .from('term_memberships')
    .update(payload)
    .eq('unc_email', uncEmail)
    .eq('term_id', termId);

  if (error) {
    throw new Error(`Failed to revert member state: ${error.message}`);
  }
}

export interface SpringRolloverResult {
  created: number;
  upgraded: number;
  skipped: number;
}

export async function previewSpringRollover(
  fallTermId: string,
  springTermId: string,
  clubMembers: readonly ClubMemberOption[],
): Promise<SpringRolloverPlan> {
  const supabase = requireSupabase();

  const [fallRes, springRes] = await Promise.all([
    supabase
      .from('term_memberships')
      .select('unc_email, dse_status, dues_status, dues_source')
      .eq('term_id', fallTermId)
      .or('dues_source.in.(full_year,exec),dues_status.eq.exempt'),
    supabase
      .from('term_memberships')
      .select('unc_email, dse_status, dues_status, dues_source')
      .eq('term_id', springTermId),
  ]);

  if (fallRes.error) {
    throw new Error(`Failed to load Fall memberships: ${fallRes.error.message}`);
  }
  if (springRes.error) {
    throw new Error(
      `Failed to load Spring memberships: ${springRes.error.message}`,
    );
  }

  const namesByEmail = new Map<string, string>();
  for (const member of clubMembers) {
    namesByEmail.set(normalizeUncEmail(member.unc_email), member.name);
  }

  return planSpringRollover(
    (fallRes.data ?? []) as RolloverSourceRow[],
    (springRes.data ?? []) as RolloverSourceRow[],
    namesByEmail,
  );
}

export async function executeSpringRollover(
  springTermId: string,
  plan: SpringRolloverPlan,
): Promise<SpringRolloverResult> {
  const supabase = requireSupabase();

  if (plan.toCreate.length > 0) {
    const rowsToInsert = plan.toCreate.map((item) => ({
      unc_email: item.unc_email,
      term_id: springTermId,
      dse_status: item.dse_status,
      dues_status: item.dues_status,
      dues_source: item.dues_source,
    }));

    const { error: insertError } = await supabase
      .from('term_memberships')
      .upsert(rowsToInsert, {
        onConflict: 'unc_email,term_id',
        ignoreDuplicates: true,
      });

    if (insertError) {
      throw new Error(
        `Failed to create rolled-over Spring rows: ${insertError.message}`,
      );
    }
  }

  for (const item of plan.toUpgrade) {
    const { error: upgradeError } = await supabase
      .from('term_memberships')
      .update({
        dues_status: item.dues_status,
        dues_source: item.dues_source,
      })
      .eq('unc_email', item.unc_email)
      .eq('term_id', springTermId)
      .eq('dues_status', 'unpaid');

    if (upgradeError) {
      throw new Error(
        `Failed to upgrade ${item.unc_email}: ${upgradeError.message}`,
      );
    }
  }

  return {
    created: plan.toCreate.length,
    upgraded: plan.toUpgrade.length,
    skipped: plan.toSkip.length,
  };
}

export interface CsvImportApplySummary {
  created: number;
  upgraded: number;
  unchanged: number;
  unmatched: number;
}

export async function executeCsvImport(
  activeTermId: string,
  plan: CsvImportPlan,
): Promise<CsvImportApplySummary> {
  const supabase = requireSupabase();

  if (plan.toCreate.length > 0) {
    const memberRows = plan.toCreate.map((item) => ({
      unc_email: item.unc_email,
      name: item.name,
    }));

    const { error: membersError } = await supabase
      .from('members')
      .upsert(memberRows, { onConflict: 'unc_email' });

    if (membersError) {
      throw new Error(
        `Failed to create CSV member profiles: ${membersError.message}`,
      );
    }

    const membershipRows = plan.toCreate.map((item) => ({
      unc_email: item.unc_email,
      term_id: activeTermId,
      dse_status: item.dse_status,
      dues_status: item.dues_status,
      dues_source: item.dues_source,
      groupme_invited: item.groupme_invited,
      teamreach_invited: item.teamreach_invited,
    }));

    const { error: tmError } = await supabase
      .from('term_memberships')
      .upsert(membershipRows, { onConflict: 'unc_email,term_id' });

    if (tmError) {
      throw new Error(
        `Failed to create CSV term memberships: ${tmError.message}`,
      );
    }
  }

  for (const item of plan.toUpgrade) {
    const { error: upgradeError } = await supabase
      .from('term_memberships')
      .update(item.patch)
      .eq('unc_email', item.unc_email)
      .eq('term_id', activeTermId);

    if (upgradeError) {
      throw new Error(
        `Failed to update ${item.unc_email}: ${upgradeError.message}`,
      );
    }
  }

  return {
    created: plan.toCreate.length,
    upgraded: plan.toUpgrade.length,
    unchanged: plan.unchanged.length,
    unmatched: plan.unmatched.length,
  };
}
