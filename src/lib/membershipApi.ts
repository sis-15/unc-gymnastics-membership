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
  CurrentTermMembership,
  DuesPlan,
  DuesStatus,
  ImportLog,
  PlanType,
  Term,
  UnmatchedPayment,
} from '../types/database';
import { requireSupabase } from './supabase';

const EMAIL_VALIDATION_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface DashboardData {
  settings: AppSettings;
  members: CurrentTermMembership[];
  lastImport: ImportLog | null;
  unmatchedPayments: UnmatchedPayment[];
  terms: Term[];
  duesPlans: DuesPlan[];
}

export interface CreateTermInput {
  id: string;
  name: string;
  academic_year: string | null;
  start_date: string | null;
}

export interface DuesPlanInput {
  term_id: string;
  name: string;
  coverage: PlanType;
  base_amount: number;
  late_amount: number | null;
  increase_after_weeks: number | null;
  increase_date_override: string | null;
  base_checkout_url: string;
  late_checkout_url: string | null;
  is_active: boolean;
  sort_order: number;
}

export interface DueFlowSyncSummary {
  processed: number;
  matched: number;
  unmatched: number;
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

export async function fetchDashboardData(): Promise<DashboardData> {
  const supabase = requireSupabase();

  const [
    settingsRes,
    membersRes,
    importLogRes,
    unmatchedRes,
    termsRes,
    plansRes,
  ] = await Promise.all([
    supabase
      .from('settings')
      .select('id, active_term_id, dues_required')
      .eq('id', 1)
      .single(),
    supabase
      .from('current_term_memberships')
      .select(
        'id, unc_email, name, payment_emails, member_created_at, term_id, dse_status, dues_status, plan_type, amount_paid, last_dse_sync, dues_required, is_active',
      )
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
        'id, term_id, name, coverage, base_amount, late_amount, increase_after_weeks, increase_date_override, base_checkout_url, late_checkout_url, is_active, sort_order',
      )
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
  ]);

  if (settingsRes.error) {
    throw new Error(`Failed to load settings: ${settingsRes.error.message}`);
  }
  if (membersRes.error) {
    throw new Error(`Failed to load members: ${membersRes.error.message}`);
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

  return {
    settings: settingsRes.data as AppSettings,
    members: (membersRes.data ?? []) as CurrentTermMembership[],
    lastImport: (importLogRes.data as ImportLog | null) ?? null,
    unmatchedPayments: (unmatchedRes.data ?? []) as UnmatchedPayment[],
    terms: (termsRes.data ?? []) as Term[],
    duesPlans: ((plansRes.data ?? []) as Record<string, unknown>[]).map(
      normalizeDuesPlanRow,
    ),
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
): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from('term_memberships')
    .update({ dues_status: duesStatus })
    .eq('unc_email', uncEmail)
    .eq('term_id', termId);

  if (error) {
    throw new Error(`Failed to update dues status: ${error.message}`);
  }
}

export async function addMemberPaymentEmail(
  uncEmail: string,
  currentPaymentEmails: readonly string[],
  rawEmail: string,
): Promise<void> {
  const normalized = rawEmail.trim().toLowerCase();
  if (!EMAIL_VALIDATION_REGEX.test(normalized)) {
    throw new Error('Please enter a valid email address.');
  }
  if (normalized === uncEmail.trim().toLowerCase()) {
    throw new Error('Primary UNC email is already linked automatically.');
  }
  if (currentPaymentEmails.includes(normalized)) {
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

  // 4. Record import summary in audit log
  const { error: logError } = await supabase.from('import_logs').insert({
    records_processed: parseResult.records.length,
    new_members: diff.toInsert.length,
    updated_members: diff.toUpdate.length,
    status_changes: diff.statusChanges.length,
  });

  if (logError) {
    throw new Error(`Failed to write import log: ${logError.message}`);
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
  const normalizedPayerEmail = payment.payer_email.trim().toLowerCase();

  // 1. Append payer_email to members.payment_emails if not already linked
  if (
    normalizedPayerEmail &&
    normalizedPayerEmail !== member.unc_email.trim().toLowerCase() &&
    !member.payment_emails.includes(normalizedPayerEmail)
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

  // 2. Mark member's current term dues as paid
  const membershipUpdate: {
    dues_status: 'paid';
    plan_type?: 'semester' | 'annual';
    amount_paid?: number;
  } = {
    dues_status: 'paid',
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

export async function updateTermStartDate(
  termId: string,
  startDate: string | null,
): Promise<void> {
  const supabase = requireSupabase();
  const normalized = startDate?.trim() || null;
  const { error } = await supabase
    .from('terms')
    .update({ start_date: normalized })
    .eq('id', termId);

  if (error) {
    throw new Error(`Failed to update term start date: ${error.message}`);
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
  const { error } = await supabase.from('dues_plans').insert({
    term_id: input.term_id,
    name: input.name.trim(),
    coverage: input.coverage,
    base_amount: input.base_amount,
    late_amount: input.late_amount,
    increase_after_weeks: input.increase_after_weeks,
    increase_date_override: input.increase_date_override?.trim() || null,
    base_checkout_url: input.base_checkout_url.trim(),
    late_checkout_url: input.late_checkout_url?.trim() || null,
    is_active: input.is_active,
    sort_order: input.sort_order,
  });

  if (error) {
    throw new Error(`Failed to create dues plan: ${error.message}`);
  }
}

export async function updateDuesPlan(
  planId: string,
  input: Partial<DuesPlanInput>,
): Promise<void> {
  const supabase = requireSupabase();
  const payload: Record<string, unknown> = { ...input };
  if (typeof input.name === 'string') {
    payload.name = input.name.trim();
  }
  if (typeof input.base_checkout_url === 'string') {
    payload.base_checkout_url = input.base_checkout_url.trim();
  }
  if (input.late_checkout_url !== undefined) {
    payload.late_checkout_url = input.late_checkout_url?.trim() || null;
  }
  if (input.increase_date_override !== undefined) {
    payload.increase_date_override =
      input.increase_date_override?.trim() || null;
  }

  const { error } = await supabase
    .from('dues_plans')
    .update(payload)
    .eq('id', planId);

  if (error) {
    throw new Error(`Failed to update dues plan: ${error.message}`);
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
