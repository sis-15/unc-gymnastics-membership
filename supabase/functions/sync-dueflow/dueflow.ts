export type DueFlowPlanType = 'semester' | 'annual';

export interface NormalizedDueFlowPayment {
  dueflow_payment_id: string;
  member_id: string | null;
  payer_email: string;
  unc_email_input: string | null;
  amount_paid: number | null;
  plan_type: DueFlowPlanType | null;
  paid_at: string;
  paid_to_date: string | null;
}

export interface MemberLookupRow {
  unc_email: string;
  payment_emails: readonly string[];
}

export interface MatchedDueFlowPayment {
  unc_email: string;
  matched_via: 'unc_email' | 'payment_emails';
  payment: NormalizedDueFlowPayment;
}

export interface UnmatchedDueFlowPayment {
  dueflow_payment_id: string;
  payer_email: string;
  amount_paid: number | null;
  plan_type: DueFlowPlanType | null;
  paid_at: string;
}

export interface DueFlowReconcileResult {
  processed: number;
  matched: MatchedDueFlowPayment[];
  unmatched: UnmatchedDueFlowPayment[];
  skipped: number;
}

export interface NormalizePaymentOptions {
  memberEmailsById?: ReadonlyMap<string, string>;
  termStartDate?: string | null;
}

const PAID_STATUSES = new Set([
  'paid',
  'succeeded',
  'completed',
  'settled',
  'complete',
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UNC_FIELD_KEY_REGEX = /unc.*email|unc_email|uncemail/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim().toLowerCase();
  return EMAIL_REGEX.test(trimmed) ? trimmed : null;
}

function normalizeId(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function parseAmount(raw: Record<string, unknown>): number | null {
  const centFields = [raw.amount_in_cents, raw.amount_cents, raw.amountInCents];
  for (const centVal of centFields) {
    if (
      typeof centVal === 'number' &&
      Number.isFinite(centVal) &&
      centVal >= 0
    ) {
      return Math.round(centVal) / 100;
    }
  }

  const dollarFields = [
    raw.amount,
    raw.amount_paid,
    raw.amountPaid,
    raw.total,
    raw.amount_received,
    raw.net_amount,
  ];
  for (const val of dollarFields) {
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return val;
    }
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val.trim().replace(/^\$/, ''));
      if (Number.isFinite(parsed) && parsed >= 0) {
        return parsed;
      }
    }
  }

  return null;
}

function parseTimestamp(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const date = new Date(value.trim());
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

function parsePaidAt(raw: Record<string, unknown>): string | null {
  const candidates = [
    raw.paidAt,
    raw.paid_at,
    raw.createdAt,
    raw.created_at,
    raw.timestamp,
    raw.date,
  ];

  for (const candidate of candidates) {
    const parsed = parseTimestamp(candidate);
    if (parsed) {
      return parsed;
    }
  }

  return null;
}

function extractPayerEmail(raw: Record<string, unknown>): string | null {
  const directCandidates: unknown[] = [
    raw.payer_email,
    raw.payerEmail,
    raw.email,
    raw.customer_email,
    raw.customerEmail,
    raw.receipt_email,
  ];

  if (isRecord(raw.customer)) {
    directCandidates.push(raw.customer.email);
  }
  if (isRecord(raw.payer)) {
    directCandidates.push(raw.payer.email);
  }
  if (isRecord(raw.member)) {
    directCandidates.push(raw.member.email);
  }
  if (isRecord(raw.billing_details)) {
    directCandidates.push(raw.billing_details.email);
  }

  for (const candidate of directCandidates) {
    const email = normalizeEmail(candidate);
    if (email) {
      return email;
    }
  }

  return null;
}

function findUncEmailInMap(obj: Record<string, unknown>): string | null {
  for (const [key, val] of Object.entries(obj)) {
    if (UNC_FIELD_KEY_REGEX.test(key)) {
      const email = normalizeEmail(val);
      if (email) {
        return email;
      }
    }
  }
  return null;
}

function extractCustomUncEmail(raw: Record<string, unknown>): string | null {
  const direct =
    normalizeEmail(raw.unc_email) ?? normalizeEmail(raw.uncEmail);
  if (direct) {
    return direct;
  }

  if (isRecord(raw.metadata)) {
    const fromMeta = findUncEmailInMap(raw.metadata);
    if (fromMeta) {
      return fromMeta;
    }
  }

  const fieldContainers = [
    raw.custom_fields,
    raw.customFields,
    raw.fields,
    raw.answers,
  ];

  for (const container of fieldContainers) {
    if (Array.isArray(container)) {
      for (const item of container) {
        if (!isRecord(item)) {
          continue;
        }
        const label = [item.label, item.name, item.key, item.title].find(
          (v): v is string => typeof v === 'string',
        );
        if (label && UNC_FIELD_KEY_REGEX.test(label)) {
          const email =
            normalizeEmail(item.value) ??
            normalizeEmail(item.answer) ??
            normalizeEmail(item.response);
          if (email) {
            return email;
          }
        }
      }
    } else if (isRecord(container)) {
      const fromMap = findUncEmailInMap(container);
      if (fromMap) {
        return fromMap;
      }
    }
  }

  return null;
}

function extractPlanType(raw: Record<string, unknown>): DueFlowPlanType | null {
  const candidates: unknown[] = [
    raw.plan_type,
    raw.planType,
    raw.plan_name,
    raw.planName,
    raw.description,
    raw.title,
    raw.memo,
  ];

  if (isRecord(raw.plan)) {
    candidates.push(raw.plan.type, raw.plan.name, raw.plan.interval);
  }
  if (isRecord(raw.product)) {
    candidates.push(raw.product.name);
  }
  if (isRecord(raw.item)) {
    candidates.push(raw.item.name);
  }
  if (isRecord(raw.metadata)) {
    candidates.push(raw.metadata.plan_type, raw.metadata.plan);
  }

  for (const candidate of candidates) {
    if (typeof candidate !== 'string') {
      continue;
    }
    const lower = candidate.toLowerCase();
    if (lower.includes('annual') || lower.includes('year')) {
      return 'annual';
    }
    if (
      lower.includes('semester') ||
      lower.includes('spring') ||
      lower.includes('fall')
    ) {
      return 'semester';
    }
  }

  return null;
}

function isPaidPayment(raw: Record<string, unknown>): boolean {
  if (raw.refunded === true) {
    return false;
  }
  if (typeof raw.amount_refunded === 'number' && raw.amount_refunded > 0) {
    return false;
  }

  const statusVal = raw.status ?? raw.payment_status ?? raw.state;
  if (typeof statusVal === 'string') {
    return PAID_STATUSES.has(statusVal.trim().toLowerCase());
  }

  return raw.paid === true;
}

function resolveOptions(
  optionsOrMap?: ReadonlyMap<string, string> | NormalizePaymentOptions,
): NormalizePaymentOptions {
  if (!optionsOrMap) {
    return {};
  }
  if (optionsOrMap instanceof Map) {
    return { memberEmailsById: optionsOrMap };
  }
  return optionsOrMap as NormalizePaymentOptions;
}

function isBeforeCutoff(paidAtIso: string, termStartDate: string): boolean {
  const cutoffMs = Date.parse(termStartDate);
  const paidMs = Date.parse(paidAtIso);
  if (Number.isNaN(cutoffMs) || Number.isNaN(paidMs)) {
    return false;
  }
  return paidMs < cutoffMs;
}

/**
 * Builds a `memberId -> normalized email` lookup map from `/v1/members` records.
 */
export function buildDueFlowMemberEmailMap(
  rawMembers: readonly unknown[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const raw of rawMembers) {
    if (!isRecord(raw)) {
      continue;
    }
    const id = normalizeId(raw.id ?? raw.memberId ?? raw.member_id);
    const email =
      normalizeEmail(raw.email) ??
      normalizeEmail(raw.uncEmail) ??
      normalizeEmail(raw.unc_email);

    if (id && email) {
      map.set(id, email);
    }
  }
  return map;
}

/**
 * Defensively normalizes a raw DueFlow payment JSON record.
 * Resolves `memberId` via `memberEmailsById` when provided (keeping direct email fallbacks).
 * Returns null if the record is not paid or is older than `termStartDate`.
 */
export function normalizeDueFlowPayment(
  raw: unknown,
  optionsOrMap?: ReadonlyMap<string, string> | NormalizePaymentOptions,
): NormalizedDueFlowPayment | null {
  if (!isRecord(raw)) {
    return null;
  }

  if (!isPaidPayment(raw)) {
    return null;
  }

  const rawId = raw.id ?? raw.payment_id ?? raw.paymentId;
  const paymentId = normalizeId(rawId);
  if (!paymentId) {
    return null;
  }

  const { memberEmailsById, termStartDate } = resolveOptions(optionsOrMap);
  const parsedPaidAt = parsePaidAt(raw);

  if (termStartDate) {
    if (!parsedPaidAt || isBeforeCutoff(parsedPaidAt, termStartDate)) {
      return null;
    }
  }

  const memberId = normalizeId(raw.memberId ?? raw.member_id);
  const memberEmailFromMap = memberId
    ? normalizeEmail(memberEmailsById?.get(memberId))
    : null;

  const uncEmailInput = extractCustomUncEmail(raw);
  const payerEmail =
    memberEmailFromMap ?? extractPayerEmail(raw) ?? uncEmailInput;
  if (!payerEmail) {
    return null;
  }

  const paidToDate =
    parseTimestamp(raw.paidToDate ?? raw.paid_to_date) ?? null;

  return {
    dueflow_payment_id: paymentId,
    member_id: memberId,
    payer_email: payerEmail,
    unc_email_input: uncEmailInput,
    amount_paid: parseAmount(raw),
    plan_type: extractPlanType(raw),
    paid_at: parsedPaidAt ?? new Date().toISOString(),
    paid_to_date: paidToDate,
  };
}

/**
 * Matches normalized paid DueFlow payments against members:
 * 1) Checks `members.unc_email` first (using custom UNC email field, then payer_email).
 * 2) Falls back to `members.payment_emails`.
 * 3) Collects remaining records as unmatched payments.
 */
export function reconcileDueFlowPayments(
  rawPayments: readonly unknown[],
  members: readonly MemberLookupRow[],
  optionsOrMap?: ReadonlyMap<string, string> | NormalizePaymentOptions,
): DueFlowReconcileResult {
  const byUncEmail = new Set<string>();
  const byPaymentEmail = new Map<string, string>();

  for (const member of members) {
    const primary = member.unc_email.trim().toLowerCase();
    if (!primary) {
      continue;
    }
    byUncEmail.add(primary);

    for (const linked of member.payment_emails) {
      const normalizedLinked = linked.trim().toLowerCase();
      if (normalizedLinked && !byPaymentEmail.has(normalizedLinked)) {
        byPaymentEmail.set(normalizedLinked, primary);
      }
    }
  }

  const matched: MatchedDueFlowPayment[] = [];
  const unmatched: UnmatchedDueFlowPayment[] = [];
  let skipped = 0;

  for (const raw of rawPayments) {
    const normalized = normalizeDueFlowPayment(raw, optionsOrMap);
    if (!normalized) {
      skipped += 1;
      continue;
    }

    const candidates = normalized.unc_email_input
      ? [normalized.unc_email_input, normalized.payer_email]
      : [normalized.payer_email];

    let matchedEmail: string | null = null;
    let matchedVia: 'unc_email' | 'payment_emails' | null = null;

    for (const candidate of candidates) {
      if (byUncEmail.has(candidate)) {
        matchedEmail = candidate;
        matchedVia = 'unc_email';
        break;
      }
    }

    if (!matchedEmail) {
      for (const candidate of candidates) {
        const linkedPrimary = byPaymentEmail.get(candidate);
        if (linkedPrimary) {
          matchedEmail = linkedPrimary;
          matchedVia = 'payment_emails';
          break;
        }
      }
    }

    if (matchedEmail && matchedVia) {
      matched.push({
        unc_email: matchedEmail,
        matched_via: matchedVia,
        payment: normalized,
      });
    } else {
      unmatched.push({
        dueflow_payment_id: normalized.dueflow_payment_id,
        payer_email: normalized.payer_email,
        amount_paid: normalized.amount_paid,
        plan_type: normalized.plan_type,
        paid_at: normalized.paid_at,
      });
    }
  }

  return {
    processed: rawPayments.length,
    matched,
    unmatched,
    skipped,
  };
}
