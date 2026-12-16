import { normalizeUncEmail } from './email.ts';

export type DueFlowPlanType = 'semester' | 'annual';

export interface NormalizedDueFlowPayment {
  dueflow_payment_id: string;
  member_id: string | null;
  payer_email: string;
  unc_email_input: string | null;
  candidate_emails?: string[];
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

export interface CompetitionPaymentUpgrade {
  competition_id: string;
  unc_email: string;
  payment_status: 'paid';
  amount_paid: number | null;
}

export interface ActiveCompetitionRule {
  id: string;
  name: string;
  dueflow_listing_id: string | null;
}

export interface CompetitionRosterLookupRow {
  competition_id: string;
  unc_email: string;
  payment_status: 'unpaid' | 'paid' | 'waived';
}

export interface DueFlowReconcileResult {
  processed: number;
  matched: MatchedDueFlowPayment[];
  unmatched: UnmatchedDueFlowPayment[];
  competitionUpdates: CompetitionPaymentUpgrade[];
  competitionMatched: number;
  skipped: number;
}

export interface NormalizePaymentOptions {
  memberEmailsById?: ReadonlyMap<string, string>;
  termStartDate?: string | null;
  activeCompetitions?: readonly ActiveCompetitionRule[];
  competitionMembers?: readonly CompetitionRosterLookupRow[];
}

const PAID_STATUSES = new Set([
  'paid',
  'succeeded',
  'completed',
  'settled',
  'complete',
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UNC_DOMAIN_EMAIL_REGEX = /^[^\s@]+@(?:[a-z0-9-]+\.)*unc\.edu$/i;
const UNC_FIELD_KEY_REGEX = /unc.*email|unc_email|uncemail/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = normalizeUncEmail(value);
  return EMAIL_REGEX.test(normalized) ? normalized : null;
}

function isUncEmail(email: string | null): email is string {
  return email !== null && UNC_DOMAIN_EMAIL_REGEX.test(email);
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
  const centFields = [
    raw.total_in_cents,
    raw.totalInCents,
    raw.amount_in_cents,
    raw.amount_cents,
    raw.amountInCents,
  ];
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
    raw.total_amount,
    raw.totalAmount,
    raw.total,
    raw.subtotal,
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
    raw.completedAt,
    raw.completed_at,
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
    raw.buyerEmail,
    raw.buyer_email,
    raw.customerEmail,
    raw.customer_email,
    raw.payerEmail,
    raw.payer_email,
    raw.email,
    raw.receiptEmail,
    raw.receipt_email,
  ];

  if (isRecord(raw.buyer)) {
    directCandidates.push(raw.buyer.email);
  }
  if (isRecord(raw.customer)) {
    directCandidates.push(raw.customer.email);
  }
  if (isRecord(raw.payer)) {
    directCandidates.push(raw.payer.email);
  }
  if (isRecord(raw.member)) {
    directCandidates.push(raw.member.email);
  }
  if (isRecord(raw.billingDetails)) {
    directCandidates.push(raw.billingDetails.email);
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

function collectCustomFieldEntries(
  container: unknown,
  results: Array<{ key: string | null; email: string }>,
): void {
  if (Array.isArray(container)) {
    for (const item of container) {
      if (!isRecord(item)) {
        continue;
      }
      const key =
        [item.label, item.name, item.key, item.title, item.fieldName].find(
          (v): v is string => typeof v === 'string',
        ) ?? null;

      const values = [
        item.value,
        item.answer,
        item.response,
        item.text,
        item.email,
      ];
      for (const rawVal of values) {
        const email = normalizeEmail(rawVal);
        if (email) {
          results.push({ key, email });
        }
      }
    }
    return;
  }

  if (isRecord(container)) {
    for (const [key, val] of Object.entries(container)) {
      const email = normalizeEmail(val);
      if (email) {
        results.push({ key, email });
      }
    }
  }
}

function getOrderLineItems(raw: Record<string, unknown>): Record<string, unknown>[] {
  const containers = [
    raw.items,
    raw.lineItems,
    raw.line_items,
    raw.orderItems,
    raw.order_items,
    raw.products,
  ];

  const items: Record<string, unknown>[] = [];
  for (const container of containers) {
    if (Array.isArray(container)) {
      for (const item of container) {
        if (isRecord(item)) {
          items.push(item);
        }
      }
    }
  }
  return items;
}

function extractCustomUncEmail(
  raw: Record<string, unknown>,
  options: { scanAnyUncEmailValue?: boolean; includeLineItems?: boolean } = {},
): string | null {
  const direct =
    normalizeEmail(raw.unc_email) ?? normalizeEmail(raw.uncEmail);
  if (direct) {
    return direct;
  }

  const entries: Array<{ key: string | null; email: string }> = [];
  const containers: unknown[] = [
    raw.customFields,
    raw.custom_fields,
    raw.fields,
    raw.answers,
    raw.responses,
    raw.formResponses,
    raw.metadata,
  ];

  if (options.includeLineItems) {
    for (const lineItem of getOrderLineItems(raw)) {
      containers.push(
        lineItem.customFields,
        lineItem.custom_fields,
        lineItem.fields,
        lineItem.answers,
        lineItem.responses,
        lineItem.formResponses,
        lineItem.metadata,
        lineItem.options,
      );
    }
  }

  for (const container of containers) {
    collectCustomFieldEntries(container, entries);
  }

  if (options.scanAnyUncEmailValue) {
    // Prefer any custom field value shaped like @unc.edu / @*.unc.edu
    for (const entry of entries) {
      if (isUncEmail(entry.email)) {
        return entry.email;
      }
    }
  }

  for (const entry of entries) {
    if (entry.key && UNC_FIELD_KEY_REGEX.test(entry.key)) {
      return entry.email;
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
    raw.name,
    raw.memo,
  ];

  if (isRecord(raw.plan)) {
    candidates.push(raw.plan.type, raw.plan.name, raw.plan.interval);
  }
  if (isRecord(raw.product)) {
    candidates.push(raw.product.name, raw.product.title);
  }
  if (isRecord(raw.item)) {
    candidates.push(raw.item.name, raw.item.title);
  }
  if (isRecord(raw.metadata)) {
    candidates.push(raw.metadata.plan_type, raw.metadata.plan);
  }

  for (const lineItem of getOrderLineItems(raw)) {
    candidates.push(
      lineItem.name,
      lineItem.title,
      lineItem.description,
      lineItem.productName,
      lineItem.product_name,
    );
    if (isRecord(lineItem.product)) {
      candidates.push(lineItem.product.name, lineItem.product.title);
    }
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
  if (
    (typeof raw.amount_refunded === 'number' && raw.amount_refunded > 0) ||
    (typeof raw.amountRefunded === 'number' && raw.amountRefunded > 0)
  ) {
    return false;
  }

  const paymentStatusVal = raw.paymentStatus ?? raw.payment_status;
  if (typeof paymentStatusVal === 'string') {
    const normalizedPaymentStatus = paymentStatusVal.trim().toLowerCase();
    if (!PAID_STATUSES.has(normalizedPaymentStatus)) {
      return false;
    }
  }

  const statusVal =
    raw.status ?? raw.orderStatus ?? raw.order_status ?? raw.state;
  if (typeof statusVal === 'string') {
    return PAID_STATUSES.has(statusVal.trim().toLowerCase());
  }

  if (typeof paymentStatusVal === 'string') {
    return true;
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

function buildMemberEmailIndexes(members: readonly MemberLookupRow[]): {
  byUncEmail: Map<string, string>;
  byPaymentEmail: Map<string, string>;
} {
  const byUncEmail = new Map<string, string>();
  const byPaymentEmail = new Map<string, string>();

  for (const member of members) {
    const storedPrimary = member.unc_email.trim().toLowerCase();
    const normalizedPrimary = normalizeUncEmail(storedPrimary);
    if (!normalizedPrimary) {
      continue;
    }

    if (!byUncEmail.has(normalizedPrimary) || storedPrimary === normalizedPrimary) {
      byUncEmail.set(normalizedPrimary, storedPrimary);
    }

    for (const linked of member.payment_emails) {
      const normalizedLinked = normalizeUncEmail(linked);
      if (normalizedLinked && !byPaymentEmail.has(normalizedLinked)) {
        byPaymentEmail.set(normalizedLinked, storedPrimary);
      }
    }
  }

  return { byUncEmail, byPaymentEmail };
}

function resolveMemberEmail(
  candidates: readonly string[],
  byUncEmail: ReadonlyMap<string, string>,
  byPaymentEmail: ReadonlyMap<string, string>,
): { uncEmail: string; matchedVia: 'unc_email' | 'payment_emails' } | null {
  for (const candidate of candidates) {
    const normalizedCandidate = normalizeUncEmail(candidate);
    const matchedPrimary = byUncEmail.get(normalizedCandidate);
    if (matchedPrimary) {
      return { uncEmail: matchedPrimary, matchedVia: 'unc_email' };
    }
  }
  for (const candidate of candidates) {
    const normalizedCandidate = normalizeUncEmail(candidate);
    const linkedPrimary = byPaymentEmail.get(normalizedCandidate);
    if (linkedPrimary) {
      return { uncEmail: linkedPrimary, matchedVia: 'payment_emails' };
    }
  }
  return null;
}

function getNormalizedCandidates(
  normalized: NormalizedDueFlowPayment,
): string[] {
  if (normalized.candidate_emails?.length) {
    return normalized.candidate_emails;
  }
  return normalized.unc_email_input
    ? [normalized.unc_email_input, normalized.payer_email]
    : [normalized.payer_email];
}

function extractListingIdsFromObject(obj: Record<string, unknown>): string[] {
  const ids: string[] = [];
  const rawCandidates: unknown[] = [
    obj.listingId,
    obj.listing_id,
    obj.storeListingId,
    obj.store_listing_id,
    obj.productId,
    obj.product_id,
  ];
  if (isRecord(obj.listing)) {
    rawCandidates.push(obj.listing.id);
  }
  if (isRecord(obj.product)) {
    rawCandidates.push(obj.product.id);
  }
  for (const candidate of rawCandidates) {
    const id = normalizeId(candidate);
    if (id) {
      ids.push(id.toLowerCase());
    }
  }
  return ids;
}

function extractOrderNames(raw: Record<string, unknown>): string[] {
  const names: string[] = [];
  const candidates: unknown[] = [raw.title, raw.name, raw.description];
  for (const item of getOrderLineItems(raw)) {
    candidates.push(
      item.name,
      item.title,
      item.description,
      item.productName,
      item.product_name,
    );
    if (isRecord(item.product)) {
      candidates.push(item.product.name, item.product.title);
    }
  }
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      names.push(candidate.trim().toLowerCase());
    }
  }
  return names;
}

function matchStoreOrderToCompetition(
  raw: Record<string, unknown>,
  activeCompetitions: readonly ActiveCompetitionRule[],
): ActiveCompetitionRule | null {
  if (activeCompetitions.length === 0) {
    return null;
  }

  const orderListingIds = new Set<string>(extractListingIdsFromObject(raw));
  for (const item of getOrderLineItems(raw)) {
    for (const id of extractListingIdsFromObject(item)) {
      orderListingIds.add(id);
    }
  }

  for (const comp of activeCompetitions) {
    const listingId = comp.dueflow_listing_id?.trim().toLowerCase();
    if (listingId && orderListingIds.has(listingId)) {
      return comp;
    }
  }

  const orderNames = extractOrderNames(raw);
  for (const comp of activeCompetitions) {
    const compName = comp.name.trim().toLowerCase();
    if (
      compName.length >= 3 &&
      orderNames.some((orderName) => orderName.includes(compName))
    ) {
      return comp;
    }
  }

  return null;
}

function reconcileNormalizedItems(
  rawItems: readonly unknown[],
  normalizer: (raw: unknown) => NormalizedDueFlowPayment | null,
  members: readonly MemberLookupRow[],
): DueFlowReconcileResult {
  const { byUncEmail, byPaymentEmail } = buildMemberEmailIndexes(members);
  const matched: MatchedDueFlowPayment[] = [];
  const unmatched: UnmatchedDueFlowPayment[] = [];
  let skipped = 0;

  for (const raw of rawItems) {
    const normalized = normalizer(raw);
    if (!normalized) {
      skipped += 1;
      continue;
    }

    const candidates = getNormalizedCandidates(normalized);
    const resolved = resolveMemberEmail(candidates, byUncEmail, byPaymentEmail);

    if (resolved) {
      matched.push({
        unc_email: resolved.uncEmail,
        matched_via: resolved.matchedVia,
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
    processed: rawItems.length,
    matched,
    unmatched,
    competitionUpdates: [],
    competitionMatched: 0,
    skipped,
  };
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
 * Defensively normalizes a raw DueFlow payment JSON record (`/v1/payments`).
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
 * Normalizes a raw DueFlow Store order (`/v1/store/orders`).
 * Email priority:
 * 1. Any custom field value on the order or its line items looking like `@unc.edu`
 * 2. Guest/buyer email on the order (`buyerEmail`, `customerEmail`, `email`, `buyer.email`)
 * 3. `memberId` lookup in `/v1/members` map
 */
export function normalizeDueFlowStoreOrder(
  raw: unknown,
  optionsOrMap?: ReadonlyMap<string, string> | NormalizePaymentOptions,
): NormalizedDueFlowPayment | null {
  if (!isRecord(raw)) {
    return null;
  }

  if (!isPaidPayment(raw)) {
    return null;
  }

  const rawId = raw.id ?? raw.orderId ?? raw.order_id;
  const orderId = normalizeId(rawId);
  if (!orderId) {
    return null;
  }

  const { memberEmailsById, termStartDate } = resolveOptions(optionsOrMap);
  const parsedPaidAt = parsePaidAt(raw);

  if (termStartDate) {
    if (!parsedPaidAt || isBeforeCutoff(parsedPaidAt, termStartDate)) {
      return null;
    }
  }

  const customUncEmail = extractCustomUncEmail(raw, {
    scanAnyUncEmailValue: true,
    includeLineItems: true,
  });
  const buyerEmail = extractPayerEmail(raw);
  const memberId = normalizeId(raw.memberId ?? raw.member_id);
  const memberEmailFromMap = memberId
    ? normalizeEmail(memberEmailsById?.get(memberId))
    : null;

  const candidateEmails: string[] = [];
  for (const email of [customUncEmail, buyerEmail, memberEmailFromMap]) {
    if (email && !candidateEmails.includes(email)) {
      candidateEmails.push(email);
    }
  }

  if (candidateEmails.length === 0) {
    return null;
  }

  return {
    dueflow_payment_id: orderId,
    member_id: memberId,
    payer_email: candidateEmails[0],
    unc_email_input: customUncEmail,
    candidate_emails: candidateEmails,
    amount_paid: parseAmount(raw),
    plan_type: extractPlanType(raw),
    paid_at: parsedPaidAt ?? new Date().toISOString(),
    paid_to_date: parseTimestamp(raw.paidToDate ?? raw.paid_to_date) ?? null,
  };
}

/**
 * Matches normalized paid DueFlow payments (`/v1/payments`) against members.
 */
export function reconcileDueFlowPayments(
  rawPayments: readonly unknown[],
  members: readonly MemberLookupRow[],
  optionsOrMap?: ReadonlyMap<string, string> | NormalizePaymentOptions,
): DueFlowReconcileResult {
  return reconcileNormalizedItems(
    rawPayments,
    (raw) => normalizeDueFlowPayment(raw, optionsOrMap),
    members,
  );
}

/**
 * Matches normalized paid DueFlow Store orders (`/v1/store/orders`) against:
 * 1) Active competitions (by listing ID or name), updating `competition_members` from `unpaid` -> `paid`
 *    without touching regular semester dues (`term_memberships`) or downgrading `paid`/`waived`.
 * 2) Regular semester dues (`members.unc_email`, then `members.payment_emails`) for non-competition orders.
 */
export function reconcileDueFlowStoreOrders(
  rawOrders: readonly unknown[],
  members: readonly MemberLookupRow[],
  optionsOrMap?: ReadonlyMap<string, string> | NormalizePaymentOptions,
): DueFlowReconcileResult {
  const options = resolveOptions(optionsOrMap);
  const activeCompetitions = options.activeCompetitions ?? [];

  if (activeCompetitions.length === 0) {
    return reconcileNormalizedItems(
      rawOrders,
      (raw) => normalizeDueFlowStoreOrder(raw, optionsOrMap),
      members,
    );
  }

  const { byUncEmail, byPaymentEmail } = buildMemberEmailIndexes(members);
  const rosterEntryByKey = new Map<
    string,
    { unc_email: string; payment_status: 'unpaid' | 'paid' | 'waived' }
  >();
  for (const row of options.competitionMembers ?? []) {
    const storedEmail = row.unc_email.trim().toLowerCase();
    const normalizedEmail = normalizeUncEmail(storedEmail);
    if (normalizedEmail) {
      const key = `${row.competition_id}::${normalizedEmail}`;
      const existing = rosterEntryByKey.get(key);
      if (!existing || storedEmail === normalizedEmail) {
        rosterEntryByKey.set(key, {
          unc_email: storedEmail,
          payment_status: row.payment_status,
        });
      }
    }
  }

  const matched: MatchedDueFlowPayment[] = [];
  const unmatched: UnmatchedDueFlowPayment[] = [];
  const competitionUpdates: CompetitionPaymentUpgrade[] = [];
  let competitionMatched = 0;
  let skipped = 0;

  for (const raw of rawOrders) {
    const matchedComp = isRecord(raw)
      ? matchStoreOrderToCompetition(raw, activeCompetitions)
      : null;

    const normalized = normalizeDueFlowStoreOrder(raw, optionsOrMap);
    if (!normalized) {
      skipped += 1;
      continue;
    }

    const candidates = getNormalizedCandidates(normalized);
    const resolved = resolveMemberEmail(candidates, byUncEmail, byPaymentEmail);

    if (matchedComp) {
      // Critical guardrail: competition orders never mark regular semester dues as paid
      if (!resolved) {
        skipped += 1;
        continue;
      }

      const rosterKey = `${matchedComp.id}::${normalizeUncEmail(resolved.uncEmail)}`;
      const currentEntry = rosterEntryByKey.get(rosterKey);
      if (!currentEntry) {
        skipped += 1;
        continue;
      }

      competitionMatched += 1;
      if (currentEntry.payment_status === 'unpaid') {
        competitionUpdates.push({
          competition_id: matchedComp.id,
          unc_email: currentEntry.unc_email,
          payment_status: 'paid',
          amount_paid: normalized.amount_paid,
        });
        rosterEntryByKey.set(rosterKey, {
          unc_email: currentEntry.unc_email,
          payment_status: 'paid',
        });
      }
      continue;
    }

    if (resolved) {
      matched.push({
        unc_email: resolved.uncEmail,
        matched_via: resolved.matchedVia,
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
    processed: rawOrders.length,
    matched,
    unmatched,
    competitionUpdates,
    competitionMatched,
    skipped,
  };
}

/**
 * Reconciles both `/v1/payments` and `/v1/store/orders` into a single combined summary.
 */
export function reconcileDueFlowAll(
  rawPayments: readonly unknown[],
  rawStoreOrders: readonly unknown[],
  members: readonly MemberLookupRow[],
  optionsOrMap?: ReadonlyMap<string, string> | NormalizePaymentOptions,
): DueFlowReconcileResult {
  const paymentsResult = reconcileDueFlowPayments(
    rawPayments,
    members,
    optionsOrMap,
  );
  const ordersResult = reconcileDueFlowStoreOrders(
    rawStoreOrders,
    members,
    optionsOrMap,
  );

  return {
    processed: paymentsResult.processed + ordersResult.processed,
    matched: [...paymentsResult.matched, ...ordersResult.matched],
    unmatched: [...paymentsResult.unmatched, ...ordersResult.unmatched],
    competitionUpdates: ordersResult.competitionUpdates,
    competitionMatched: ordersResult.competitionMatched,
    skipped: paymentsResult.skipped + ordersResult.skipped,
  };
}
