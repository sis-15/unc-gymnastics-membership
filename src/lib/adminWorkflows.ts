import type {
  DuesSource,
  DuesStatus,
  PlanType,
  Term,
} from '../types/database';
import { normalizeUncEmail } from './email';

export interface AuditDiffEntry {
  field: string;
  label: string;
  oldDisplay: string;
  newDisplay: string;
}

export interface RevertMembershipPayload {
  dse_status: string;
  dues_status: DuesStatus;
  dues_source: DuesSource | null;
  groupme_invited: boolean;
  teamreach_invited: boolean;
  plan_type: PlanType | null;
  amount_paid: number | null;
}

export interface SpringRolloverGateResult {
  allowed: boolean;
  reason: string;
  springTerm: Term | null;
  fallTerm: Term | null;
}

export interface RolloverSourceRow {
  unc_email: string;
  dse_status: string;
  dues_status: DuesStatus;
  dues_source: DuesSource | null;
}

export interface RolloverCreateItem {
  unc_email: string;
  name: string;
  dse_status: 'not_present';
  dues_status: 'paid';
  dues_source: DuesSource | null;
  fall_dues_status: DuesStatus;
}

export interface RolloverUpgradeItem {
  unc_email: string;
  name: string;
  current_dse_status: string;
  dues_status: 'paid';
  dues_source: DuesSource | null;
  fall_dues_status: DuesStatus;
}

export interface RolloverSkipItem {
  unc_email: string;
  name: string;
  current_dse_status: string;
  current_dues_status: DuesStatus;
  current_dues_source: DuesSource | null;
}

export interface SpringRolloverPlan {
  toCreate: RolloverCreateItem[];
  toUpgrade: RolloverUpgradeItem[];
  toSkip: RolloverSkipItem[];
}

const IGNORED_AUDIT_FIELDS = new Set([
  'id',
  'unc_email',
  'term_id',
  'last_dse_sync',
  'updated_at',
  'created_at',
]);

const FIELD_ORDER = [
  'dse_status',
  'dues_status',
  'dues_source',
  'plan_type',
  'amount_paid',
  'groupme_invited',
  'teamreach_invited',
];

const FIELD_LABELS: Record<string, string> = {
  dse_status: 'dse_status',
  dues_status: 'dues_status',
  dues_source: 'dues_source',
  plan_type: 'plan_type',
  amount_paid: 'amount_paid',
  groupme_invited: 'groupme_invited',
  teamreach_invited: 'teamreach_invited',
};

const VALID_DUES_STATUSES = new Set<DuesStatus>(['unpaid', 'paid', 'exempt']);
const VALID_DUES_SOURCES = new Set<DuesSource>([
  'dueflow',
  'full_year',
  'exec',
  'manual',
]);

function normalizeAuditComparable(value: unknown): unknown {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  return value;
}

function formatAuditValue(value: unknown): string {
  const normalized = normalizeAuditComparable(value);
  if (normalized === null) {
    return 'none';
  }
  if (typeof normalized === 'boolean') {
    return normalized ? 'true' : 'false';
  }
  return String(normalized);
}

function sortAuditFields(keys: Iterable<string>): string[] {
  return [...keys].sort((a, b) => {
    const aIdx = FIELD_ORDER.indexOf(a);
    const bIdx = FIELD_ORDER.indexOf(b);
    if (aIdx !== -1 && bIdx !== -1) {
      return aIdx - bIdx;
    }
    if (aIdx !== -1) {
      return -1;
    }
    if (bIdx !== -1) {
      return 1;
    }
    return a.localeCompare(b);
  });
}

/**
 * Computes readable field-level diffs between `old_data` and `new_data`
 * in `member_audit_log`, ignoring noisy timestamps (`last_dse_sync`, `updated_at`).
 */
export function computeAuditDiff(
  oldData: Record<string, unknown> | null,
  newData: Record<string, unknown> | null,
): AuditDiffEntry[] {
  const allKeys = new Set<string>();

  if (oldData) {
    for (const key of Object.keys(oldData)) {
      if (!IGNORED_AUDIT_FIELDS.has(key)) {
        allKeys.add(key);
      }
    }
  }
  if (newData) {
    for (const key of Object.keys(newData)) {
      if (!IGNORED_AUDIT_FIELDS.has(key)) {
        allKeys.add(key);
      }
    }
  }

  const diffs: AuditDiffEntry[] = [];
  for (const field of sortAuditFields(allKeys)) {
    const rawOld = oldData ? oldData[field] : null;
    const rawNew = newData ? newData[field] : null;

    const compOld = normalizeAuditComparable(rawOld);
    const compNew = normalizeAuditComparable(rawNew);

    if (!oldData && newData) {
      if (compNew !== null) {
        diffs.push({
          field,
          label: FIELD_LABELS[field] ?? field,
          oldDisplay: 'none',
          newDisplay: formatAuditValue(rawNew),
        });
      }
      continue;
    }

    if (oldData && !newData) {
      if (compOld !== null) {
        diffs.push({
          field,
          label: FIELD_LABELS[field] ?? field,
          oldDisplay: formatAuditValue(rawOld),
          newDisplay: 'deleted',
        });
      }
      continue;
    }

    if (JSON.stringify(compOld) !== JSON.stringify(compNew)) {
      diffs.push({
        field,
        label: FIELD_LABELS[field] ?? field,
        oldDisplay: formatAuditValue(rawOld),
        newDisplay: formatAuditValue(rawNew),
      });
    }
  }

  return diffs;
}

/**
 * Extracts editable `term_memberships` columns from an audit entry's `old_data`
 * snapshot so an officer can safely revert an accidental change.
 */
export function extractRevertPayload(
  oldData: Record<string, unknown> | null,
): RevertMembershipPayload | null {
  if (!oldData) {
    return null;
  }

  const rawDseStatus = oldData.dse_status;
  const rawDuesStatus = oldData.dues_status;
  if (
    typeof rawDseStatus !== 'string' ||
    rawDseStatus.trim() === '' ||
    typeof rawDuesStatus !== 'string' ||
    !VALID_DUES_STATUSES.has(rawDuesStatus as DuesStatus)
  ) {
    return null;
  }

  const duesStatus = rawDuesStatus as DuesStatus;
  const rawDuesSource = oldData.dues_source;
  const duesSource: DuesSource | null =
    duesStatus === 'paid' &&
    typeof rawDuesSource === 'string' &&
    VALID_DUES_SOURCES.has(rawDuesSource as DuesSource)
      ? (rawDuesSource as DuesSource)
      : null;

  const rawPlanType = oldData.plan_type;
  const planType: PlanType | null =
    rawPlanType === 'semester' || rawPlanType === 'annual' ? rawPlanType : null;

  let amountPaid: number | null = null;
  if (
    typeof oldData.amount_paid === 'number' &&
    Number.isFinite(oldData.amount_paid) &&
    oldData.amount_paid >= 0
  ) {
    amountPaid = oldData.amount_paid;
  } else if (
    typeof oldData.amount_paid === 'string' &&
    oldData.amount_paid.trim() !== ''
  ) {
    const parsed = Number(oldData.amount_paid);
    if (Number.isFinite(parsed) && parsed >= 0) {
      amountPaid = parsed;
    }
  }

  return {
    dse_status: rawDseStatus.trim(),
    dues_status: duesStatus,
    dues_source: duesSource,
    groupme_invited: Boolean(oldData.groupme_invited),
    teamreach_invited: Boolean(oldData.teamreach_invited),
    plan_type: planType,
    amount_paid: amountPaid,
  };
}

/**
 * Enforces the Strict Term Gate for Spring Rollover:
 * 1) Active term must be a Spring term (`YYYY-SPRING`)
 * 2) A matching Fall term must exist for the same academic year (e.g. `2026-FALL` for `2027-SPRING`).
 */
export function evaluateSpringRolloverGate(
  activeTermId: string,
  terms: readonly Term[],
): SpringRolloverGateResult {
  const springTerm = terms.find((term) => term.id === activeTermId) ?? null;
  if (!springTerm) {
    return {
      allowed: false,
      reason: 'Active term not found.',
      springTerm: null,
      fallTerm: null,
    };
  }

  const springMatch = /^(\d{4})-SPRING$/i.exec(springTerm.id.trim());
  if (!springMatch) {
    return {
      allowed: false,
      reason: `Switch the active term to a Spring term (e.g., 2027-SPRING) to run Spring Rollover (currently ${springTerm.id}).`,
      springTerm,
      fallTerm: null,
    };
  }

  const springYear = Number(springMatch[1]);
  const expectedFallId = `${springYear - 1}-FALL`;
  const springAcademicYear = springTerm.academic_year?.trim() || null;

  const fallTerm =
    terms.find((term) => {
      const normalizedId = term.id.trim().toUpperCase();
      if (!normalizedId.endsWith('-FALL')) {
        return false;
      }
      const termAcademicYear = term.academic_year?.trim() || null;
      if (springAcademicYear && termAcademicYear) {
        return termAcademicYear === springAcademicYear;
      }
      return normalizedId === expectedFallId;
    }) ?? null;

  if (!fallTerm) {
    const yearLabel = springAcademicYear
      ? `academic year ${springAcademicYear}`
      : `expected Fall term ${expectedFallId}`;
    return {
      allowed: false,
      reason: `No matching Fall term found for ${yearLabel}. Create the Fall term in Terms & Links first.`,
      springTerm,
      fallTerm: null,
    };
  }

  return {
    allowed: true,
    reason: `Roll over eligible Full Year / Exec / Exempt members from ${fallTerm.id} into ${springTerm.id}.`,
    springTerm,
    fallTerm,
  };
}

/**
 * Computes the dry-run Spring Rollover plan from Fall `term_memberships` and existing
 * Spring `term_memberships`. Never downgrades an existing `paid` status or overwrites
 * an existing member's `dse_status`.
 */
export function planSpringRollover(
  fallMemberships: readonly RolloverSourceRow[],
  springMemberships: readonly RolloverSourceRow[],
  memberNamesByEmail: ReadonlyMap<string, string>,
): SpringRolloverPlan {
  const springByEmail = new Map<string, RolloverSourceRow>();
  for (const row of springMemberships) {
    const email = normalizeUncEmail(row.unc_email);
    if (email) {
      springByEmail.set(email, row);
    }
  }

  const eligibleFallByEmail = new Map<string, RolloverSourceRow>();
  for (const row of fallMemberships) {
    const isEligible =
      row.dues_source === 'full_year' ||
      row.dues_source === 'exec' ||
      row.dues_status === 'exempt';

    if (!isEligible) {
      continue;
    }

    const email = normalizeUncEmail(row.unc_email);
    if (email && !eligibleFallByEmail.has(email)) {
      eligibleFallByEmail.set(email, row);
    }
  }

  const toCreate: RolloverCreateItem[] = [];
  const toUpgrade: RolloverUpgradeItem[] = [];
  const toSkip: RolloverSkipItem[] = [];

  for (const [email, fallRow] of eligibleFallByEmail.entries()) {
    const name = memberNamesByEmail.get(email) ?? email;
    const springRow = springByEmail.get(email);
    const preservedSource = fallRow.dues_source ?? null;

    if (!springRow) {
      toCreate.push({
        unc_email: email,
        name,
        dse_status: 'not_present',
        dues_status: 'paid',
        dues_source: preservedSource,
        fall_dues_status: fallRow.dues_status,
      });
      continue;
    }

    if (springRow.dues_status === 'unpaid') {
      toUpgrade.push({
        unc_email: springRow.unc_email,
        name,
        current_dse_status: springRow.dse_status,
        dues_status: 'paid',
        dues_source: preservedSource,
        fall_dues_status: fallRow.dues_status,
      });
      continue;
    }

    toSkip.push({
      unc_email: springRow.unc_email,
      name,
      current_dse_status: springRow.dse_status,
      current_dues_status: springRow.dues_status,
      current_dues_source: springRow.dues_source ?? null,
    });
  }

  const byName = <T extends { name: string; unc_email: string }>(a: T, b: T) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) ||
    a.unc_email.localeCompare(b.unc_email);

  toCreate.sort(byName);
  toUpgrade.sort(byName);
  toSkip.sort(byName);

  return { toCreate, toUpgrade, toSkip };
}
