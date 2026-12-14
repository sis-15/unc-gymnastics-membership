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
  DuesStatus,
  ImportLog,
  UnmatchedPayment,
} from '../types/database';
import { requireSupabase, supabase } from './supabase';

const EMAIL_VALIDATION_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface DashboardData {
  settings: AppSettings;
  members: CurrentTermMembership[];
  lastImport: ImportLog | null;
  unmatchedPayments: UnmatchedPayment[];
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

/**
 * Public read-only query for the member landing page (`/`).
 * Selects only `dues_required` in accordance with the anon RLS policy.
 */
export async function fetchPublicDuesRequired(): Promise<boolean> {
  if (!supabase) {
    return false;
  }

  const { data, error } = await supabase
    .from('settings')
    .select('dues_required')
    .eq('id', 1)
    .single();

  if (error) {
    throw new Error(`Failed to load dues setting: ${error.message}`);
  }

  return Boolean(data?.dues_required);
}

export async function fetchDashboardData(): Promise<DashboardData> {
  const supabase = requireSupabase();

  const [settingsRes, membersRes, importLogRes, unmatchedRes] =
    await Promise.all([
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

  return {
    settings: settingsRes.data as AppSettings,
    members: (membersRes.data ?? []) as CurrentTermMembership[],
    lastImport: (importLogRes.data as ImportLog | null) ?? null,
    unmatchedPayments: (unmatchedRes.data ?? []) as UnmatchedPayment[],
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
