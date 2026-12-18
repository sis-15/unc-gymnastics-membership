import {
  clubLinks,
  memberNeedsChatInvite,
  type ChatChannelConfig,
} from '../config/clubLinks';
import type {
  CurrentTermMembership,
  DuesSource,
  DuesStatus,
} from '../types/database';
import { normalizeUncEmail } from './email';

export const DUES_SOURCE_OPTIONS: readonly DuesSource[] = [
  'dueflow',
  'full_year',
  'exec',
  'manual',
];

export const DUES_SOURCE_LABELS: Record<DuesSource, string> = {
  dueflow: 'DueFlow',
  full_year: 'Full Year',
  exec: 'Exec',
  manual: 'Manual',
};

export interface ManualMemberInput {
  name: string;
  unc_email: string;
  dse_status?: string;
  dues_status?: DuesStatus;
  dues_source?: DuesSource | null;
}

export interface NormalizedManualMemberPayload {
  name: string;
  unc_email: string;
  dse_status: string;
  dues_status: DuesStatus;
  dues_source: DuesSource | null;
}

const MANUAL_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type RosterFilterPreset =
  | 'all'
  | 'cleared'
  | 'needs_dues'
  | 'needs_dse'
  | 'needs_invite'
  | 'incomplete';

export interface RosterPresetCounts {
  all: number;
  cleared: number;
  needs_dues: number;
  needs_dse: number;
  needs_invite: number;
  incomplete: number;
}

export type RosterSortField = 'name' | 'dse_status' | 'dues_status';
export type SortDirection = 'asc' | 'desc';

export interface RosterSortConfig {
  field: RosterSortField;
  direction: SortDirection;
}

export interface FormattedEmailList {
  emails: string[];
  text: string;
  count: number;
}

const DSE_STATUS_RANK = new Map<string, number>([
  ['Approved-Active', 0],
  ['Approved', 1],
  ['Approved-Inactive', 2],
  ['Pending', 3],
  ['Incomplete', 4],
  ['Waitlisted', 5],
  ['Disapproved', 6],
  ['Denied', 7],
  ['Expired', 8],
  ['Inactive', 9],
  ['Suspended', 10],
  ['Withdrawn', 11],
  ['not_present', 12],
]);

const DUES_STATUS_RANK = new Map<string, number>([
  ['paid', 0],
  ['exempt', 1],
  ['unpaid', 2],
]);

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

/**
 * Classifies a member into one of the four mutually exclusive DSE/dues preset buckets.
 */
export function classifyRosterPreset(
  member: Pick<CurrentTermMembership, 'dse_status' | 'dues_status'>,
): Exclude<RosterFilterPreset, 'all'> {
  const isDseApproved = member.dse_status === 'Approved-Active';
  const isDuesSettled =
    member.dues_status === 'paid' || member.dues_status === 'exempt';

  if (isDseApproved) {
    return isDuesSettled ? 'cleared' : 'needs_dues';
  }
  return isDuesSettled ? 'needs_dse' : 'incomplete';
}

/**
 * Returns true for cleared members who still need an invite in any enabled chat channel.
 */
export function isNeedsInvite(
  member: Pick<
    CurrentTermMembership,
    'dse_status' | 'dues_status' | 'groupme_invited' | 'teamreach_invited'
  >,
  chatChannels: readonly Pick<ChatChannelConfig, 'inviteField'>[] = clubLinks.chatChannels,
): boolean {
  return memberNeedsChatInvite(member, chatChannels);
}

/**
 * Counts members across `all`, `cleared`, `needs_dues`, `needs_dse`, `needs_invite`, and `incomplete`.
 */
export function countRosterPresets(
  members: readonly Pick<
    CurrentTermMembership,
    'dse_status' | 'dues_status' | 'groupme_invited' | 'teamreach_invited'
  >[],
  chatChannels: readonly Pick<ChatChannelConfig, 'inviteField'>[] = clubLinks.chatChannels,
): RosterPresetCounts {
  const counts: RosterPresetCounts = {
    all: members.length,
    cleared: 0,
    needs_dues: 0,
    needs_dse: 0,
    needs_invite: 0,
    incomplete: 0,
  };

  for (const member of members) {
    const bucket = classifyRosterPreset(member);
    counts[bucket] += 1;
    if (isNeedsInvite(member, chatChannels)) {
      counts.needs_invite += 1;
    }
  }

  return counts;
}

/**
 * Filters members by a preset status filter (`all`, `cleared`, `needs_dues`, `needs_dse`, `needs_invite`, `incomplete`).
 */
export function filterMembersByPreset<
  T extends Pick<
    CurrentTermMembership,
    'dse_status' | 'dues_status' | 'groupme_invited' | 'teamreach_invited'
  >,
>(
  members: readonly T[],
  preset: RosterFilterPreset,
  chatChannels: readonly Pick<ChatChannelConfig, 'inviteField'>[] = clubLinks.chatChannels,
): T[] {
  if (preset === 'all') {
    return [...members];
  }
  if (preset === 'needs_invite') {
    return members.filter((member) => isNeedsInvite(member, chatChannels));
  }
  return members.filter((member) => classifyRosterPreset(member) === preset);
}

/**
 * Computes the next sort state when clicking a table header column.
 */
export function getNextSortConfig(
  current: RosterSortConfig,
  field: RosterSortField,
): RosterSortConfig {
  if (current.field === field) {
    return {
      field,
      direction: current.direction === 'asc' ? 'desc' : 'asc',
    };
  }
  return { field, direction: 'asc' };
}

function compareRankedText(
  aVal: string,
  bVal: string,
  rankMap: ReadonlyMap<string, number>,
): number {
  const aRank = rankMap.get(aVal);
  const bRank = rankMap.get(bVal);

  if (aRank !== undefined && bRank !== undefined) {
    return aRank - bRank;
  }
  if (aRank !== undefined) {
    return -1;
  }
  if (bRank !== undefined) {
    return 1;
  }
  return aVal.localeCompare(bVal, undefined, { sensitivity: 'base' });
}

function compareNameAndEmail(
  a: Pick<CurrentTermMembership, 'name' | 'unc_email'>,
  b: Pick<CurrentTermMembership, 'name' | 'unc_email'>,
): number {
  const nameDiff = a.name.localeCompare(b.name, undefined, {
    sensitivity: 'base',
  });
  if (nameDiff !== 0) {
    return nameDiff;
  }
  return a.unc_email.localeCompare(b.unc_email, undefined, {
    sensitivity: 'base',
  });
}

/**
 * Returns a new sorted array of members by `name`, `dse_status`, or `dues_status`,
 * breaking ties alphabetically by member name and UNC email.
 */
export function sortMembers<
  T extends Pick<CurrentTermMembership, 'name' | 'unc_email' | 'dse_status' | 'dues_status'>,
>(members: readonly T[], sort: RosterSortConfig): T[] {
  const factor = sort.direction === 'desc' ? -1 : 1;

  return [...members].sort((a, b) => {
    if (sort.field === 'name') {
      return compareNameAndEmail(a, b) * factor;
    }

    const primaryDiff =
      sort.field === 'dse_status'
        ? compareRankedText(a.dse_status, b.dse_status, DSE_STATUS_RANK)
        : compareRankedText(a.dues_status, b.dues_status, DUES_STATUS_RANK);

    if (primaryDiff !== 0) {
      return primaryDiff * factor;
    }

    return compareNameAndEmail(a, b);
  });
}

/**
 * Deduplicates visible members' normalized `@unc.edu` addresses and formats
 * them as a comma-separated string for Gmail BCC.
 */
export function formatMemberEmailsForBcc(
  members: readonly Pick<CurrentTermMembership, 'unc_email'>[],
): FormattedEmailList {
  const seen = new Set<string>();
  const emails: string[] = [];

  for (const member of members) {
    const normalized = normalizeUncEmail(member.unc_email);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    emails.push(normalized);
  }

  return {
    emails,
    text: emails.join(', '),
    count: emails.length,
  };
}

/**
 * Formats a member's `dues_source` into a human-readable officer label.
 */
export function getDuesSourceLabel(source: DuesSource | null): string {
  if (!source) {
    return 'Unspecified';
  }
  return DUES_SOURCE_LABELS[source] ?? source;
}

/**
 * Validates and normalizes officer manual member input (`@email/@ad/@live.unc.edu -> @unc.edu`).
 */
export function prepareManualMemberInput(
  input: ManualMemberInput,
): NormalizedManualMemberPayload {
  const name = input.name.replace(/\s+/g, ' ').trim();
  if (!name) {
    throw new Error('Member name is required.');
  }

  const normalizedEmail = normalizeUncEmail(input.unc_email);
  if (
    !MANUAL_EMAIL_REGEX.test(normalizedEmail) ||
    !normalizedEmail.endsWith('@unc.edu')
  ) {
    throw new Error('Please enter a valid @unc.edu email address.');
  }

  const dseStatus = input.dse_status?.trim() || 'not_present';
  const duesStatus: DuesStatus = input.dues_status ?? 'unpaid';
  const duesSource: DuesSource | null =
    duesStatus === 'paid' ? (input.dues_source ?? 'manual') : null;

  return {
    name,
    unc_email: normalizedEmail,
    dse_status: dseStatus,
    dues_status: duesStatus,
    dues_source: duesSource,
  };
}
