import type { CurrentTermMembership } from '../types/database';
import { normalizeUncEmail } from './email';

export type ExceptionBadgeKind = 'not_present' | 'dse_incomplete' | 'dues_unpaid';

export interface ExceptionBadge {
  kind: ExceptionBadgeKind;
  label: string;
}

export interface DashboardSummary {
  totalMembers: number;
  activeMembers: number;
  dseIncomplete: number;
  duesUnpaid: number;
  exceptionsCount: number;
}

/**
 * Computes summary counts from `current_term_memberships`.
 */
export function computeDashboardSummary(
  members: readonly CurrentTermMembership[],
): DashboardSummary {
  let activeMembers = 0;
  let dseIncomplete = 0;
  let duesUnpaid = 0;
  let exceptionsCount = 0;

  for (const member of members) {
    if (member.is_active) {
      activeMembers += 1;
    } else {
      exceptionsCount += 1;
    }

    if (member.dse_status !== 'Approved-Active') {
      dseIncomplete += 1;
    }

    if (member.dues_status === 'unpaid') {
      duesUnpaid += 1;
    }
  }

  return {
    totalMembers: members.length,
    activeMembers,
    dseIncomplete,
    duesUnpaid,
    exceptionsCount,
  };
}

/**
 * Returns clear exception reason badges for a member with `is_active === false`.
 */
export function getExceptionBadges(
  member: Pick<CurrentTermMembership, 'dse_status' | 'dues_status' | 'dues_required'>,
): ExceptionBadge[] {
  const badges: ExceptionBadge[] = [];

  if (member.dse_status === 'not_present') {
    badges.push({ kind: 'not_present', label: 'Not in latest DSE' });
  } else if (member.dse_status !== 'Approved-Active') {
    badges.push({
      kind: 'dse_incomplete',
      label: `DSE incomplete (${member.dse_status})`,
    });
  }

  if (member.dues_required && member.dues_status !== 'paid') {
    badges.push({
      kind: 'dues_unpaid',
      label:
        member.dues_status === 'exempt'
          ? 'Dues unpaid (exempt)'
          : 'Dues unpaid',
    });
  }

  return badges;
}

/**
 * Filters members by name, primary UNC email, or linked payment emails.
 */
export function filterMembers(
  members: readonly CurrentTermMembership[],
  query: string,
): CurrentTermMembership[] {
  const rawNormalized = query.trim().toLowerCase();
  if (!rawNormalized) {
    return [...members];
  }
  const uncNormalized = normalizeUncEmail(rawNormalized);

  return members.filter((member) => {
    if (member.name.toLowerCase().includes(rawNormalized)) {
      return true;
    }
    const memberEmail = member.unc_email.toLowerCase();
    if (
      memberEmail.includes(rawNormalized) ||
      memberEmail.includes(uncNormalized)
    ) {
      return true;
    }
    return member.payment_emails.some((email) => {
      const lower = email.toLowerCase();
      return lower.includes(rawNormalized) || lower.includes(uncNormalized);
    });
  });
}
