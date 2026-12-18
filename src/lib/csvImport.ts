import { clubLinks, type ChatChannelConfig } from '../config/clubLinks';
import type {
  CurrentTermMembership,
  DuesSource,
  DuesStatus,
} from '../types/database';
import { normalizeUncEmail } from './email';
import type { ClubMemberOption } from './membershipApi';

export type CsvFieldRole =
  | 'ignore'
  | 'name'
  | 'email'
  | 'dues'
  | 'dseStatus'
  | 'groupmeInvited'
  | 'teamreachInvited';

export interface CsvColumnMapping {
  name: number | null;
  email: number | null;
  dues: number | null;
  dseStatus: number | null;
  groupmeInvited: number | null;
  teamreachInvited: number | null;
}

export interface ParsedCsvDuesValue {
  dues_status: DuesStatus | null;
  dues_source: DuesSource | null;
  note?: string;
}

export interface CsvImportOptions {
  allowDowngrade?: boolean;
  allowOverwriteApprovedDse?: boolean;
}

export interface CsvImportCreateItem {
  rowNumber: number;
  unc_email: string;
  name: string;
  dse_status: string;
  dues_status: DuesStatus;
  dues_source: DuesSource | null;
  groupme_invited: boolean;
  teamreach_invited: boolean;
}

export interface CsvImportUpgradePatch {
  dse_status?: string;
  dues_status?: DuesStatus;
  dues_source?: DuesSource | null;
  groupme_invited?: boolean;
  teamreach_invited?: boolean;
}

export interface CsvImportUpgradeItem {
  rowNumber: number;
  unc_email: string;
  name: string;
  patch: CsvImportUpgradePatch;
  changes: string[];
}

export interface CsvImportUnchangedItem {
  rowNumber: number;
  unc_email: string;
  name: string;
}

export interface CsvImportUnmatchedItem {
  rowNumber: number;
  rawName: string;
  rawEmail: string;
  reason: string;
}

export interface CsvImportPlan {
  toCreate: CsvImportCreateItem[];
  toUpgrade: CsvImportUpgradeItem[];
  unchanged: CsvImportUnchangedItem[];
  unmatched: CsvImportUnmatchedItem[];
}

const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CANONICAL_DSE_STATUSES = [
  'Approved-Active',
  'Approved-Inactive',
  'Disapproved',
  'Pending',
  'Incomplete',
  'Inactive',
  'Denied',
  'Expired',
  'Suspended',
  'Waitlisted',
  'Withdrawn',
  'Approved',
  'not_present',
] as const;

const DSE_BY_LOWER = new Map<string, string>(
  CANONICAL_DSE_STATUSES.map((s) => [s.toLowerCase(), s]),
);

function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Auto-detects column roles from uploaded CSV header names without assigning
 * the same column index twice. Invite columns are detected for active channels.
 */
export function autoDetectCsvColumns(
  headers: readonly string[],
  chatChannels: readonly Pick<ChatChannelConfig, 'id'>[] = clubLinks.chatChannels,
): CsvColumnMapping {
  const enabledChannelIds = new Set(chatChannels.map((ch) => ch.id));
  const mapping: CsvColumnMapping = {
    name: null,
    email: null,
    dues: null,
    dseStatus: null,
    groupmeInvited: null,
    teamreachInvited: null,
  };
  const used = new Set<number>();

  const claim = (
    role: keyof CsvColumnMapping,
    predicate: (normalized: string) => boolean,
  ) => {
    if (mapping[role] !== null) {
      return;
    }
    for (let idx = 0; idx < headers.length; idx += 1) {
      if (used.has(idx)) {
        continue;
      }
      if (predicate(normalizeHeader(headers[idx]))) {
        mapping[role] = idx;
        used.add(idx);
        return;
      }
    }
  };

  claim(
    'email',
    (h) =>
      h.includes('email') || h.includes('e mail') || h === 'onyen',
  );
  claim(
    'name',
    (h) =>
      h === 'name' ||
      h === 'full name' ||
      h === 'member name' ||
      h === 'athlete' ||
      h === 'gymnast' ||
      h.includes('member name') ||
      h.includes('full name'),
  );
  claim(
    'dseStatus',
    (h) =>
      h.includes('dse') || h.includes('compliance') || h.includes('waiver'),
  );
  claim(
    'dues',
    (h) =>
      h.includes('dues') ||
      h.includes('coverage') ||
      h.includes('payment') ||
      h.includes('plan') ||
      h === 'paid' ||
      h === 'semester',
  );
  if (enabledChannelIds.has('groupme')) {
    claim(
      'groupmeInvited',
      (h) => h.includes('groupme') || h === 'gm',
    );
  }
  if (enabledChannelIds.has('teamreach')) {
    claim(
      'teamreachInvited',
      (h) => h.includes('teamreach') || h === 'tr',
    );
  }

  // Generic fallbacks if not yet claimed
  claim('name', (h) => h.includes('name'));
  claim('dseStatus', (h) => h === 'status');

  return mapping;
}

/**
 * Parses common treasurer / Google Sheet dues labels into normalized
 * `dues_status` and `dues_source`.
 * - `full year` / `annual` -> `paid` + `full_year`
 * - `exec` / `officer` -> `paid` + `exec`
 * - `exempt` / `waived` -> `exempt` + `null`
 * - `fall semester` / `fall only` -> leave `unpaid` for Spring
 * - `paid` / `spring` -> `paid` + `manual`
 */
export function parseCsvDuesLabel(rawValue: string): ParsedCsvDuesValue {
  const cleaned = rawValue.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { dues_status: null, dues_source: null };
  }

  if (
    cleaned.includes('full year') ||
    cleaned.includes('full-year') ||
    cleaned.includes('annual') ||
    cleaned === 'fy' ||
    cleaned === 'year'
  ) {
    return { dues_status: 'paid', dues_source: 'full_year' };
  }

  if (
    cleaned.includes('exec') ||
    cleaned.includes('officer') ||
    cleaned.includes('captain')
  ) {
    return { dues_status: 'paid', dues_source: 'exec' };
  }

  if (cleaned === 'exempt' || cleaned.includes('waiv')) {
    return { dues_status: 'exempt', dues_source: null };
  }

  if (
    cleaned.includes('fall semester') ||
    cleaned.includes('fall only') ||
    cleaned === 'fall'
  ) {
    return {
      dues_status: 'unpaid',
      dues_source: null,
      note: 'Fall-only ignored for Spring dues',
    };
  }

  if (
    cleaned === 'unpaid' ||
    cleaned === 'due' ||
    cleaned === 'no' ||
    cleaned === 'none' ||
    cleaned === 'not paid' ||
    cleaned === 'pending'
  ) {
    return { dues_status: 'unpaid', dues_source: null };
  }

  if (
    cleaned === 'paid' ||
    cleaned.includes('paid') ||
    cleaned === 'yes' ||
    cleaned === 'true' ||
    cleaned === 'dueflow' ||
    cleaned.includes('spring')
  ) {
    return { dues_status: 'paid', dues_source: 'manual' };
  }

  return { dues_status: null, dues_source: null };
}

export function parseCsvDseLabel(rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return null;
  }
  return DSE_BY_LOWER.get(trimmed.toLowerCase()) ?? trimmed;
}

export function parseCsvBooleanInvite(rawValue: string): boolean | null {
  const cleaned = rawValue.trim().toLowerCase();
  if (!cleaned) {
    return null;
  }
  if (
    cleaned === 'yes' ||
    cleaned === 'y' ||
    cleaned === 'true' ||
    cleaned === '1' ||
    cleaned === 'invited' ||
    cleaned === 'sent' ||
    cleaned === 'x' ||
    cleaned === 'done' ||
    cleaned === '✓'
  ) {
    return true;
  }
  if (
    cleaned === 'no' ||
    cleaned === 'n' ||
    cleaned === 'false' ||
    cleaned === '0' ||
    cleaned === 'not invited'
  ) {
    return false;
  }
  return null;
}

function normalizeMemberNameKey(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Computes a safe dry-run CSV import plan against existing active-term memberships
 * and the club directory (`public.members`), supporting email-less sheets via exact
 * case-insensitive name matching and blocking downgrades / `Approved-Active` overwrites
 * unless explicitly overridden.
 */
export function planCsvImport(
  rows: readonly (readonly string[])[],
  mapping: CsvColumnMapping,
  existingTermMemberships: readonly CurrentTermMembership[],
  clubDirectory: readonly ClubMemberOption[],
  options: CsvImportOptions = {},
): CsvImportPlan {
  const allowDowngrade = Boolean(options.allowDowngrade);
  const allowOverwriteApprovedDse = Boolean(options.allowOverwriteApprovedDse);

  const termByEmail = new Map<string, CurrentTermMembership>();
  const nameToEmails = new Map<string, Set<string>>();
  const directoryNameByEmail = new Map<string, string>();

  const indexName = (name: string, email: string) => {
    const normEmail = normalizeUncEmail(email);
    const normName = normalizeMemberNameKey(name);
    if (!normEmail || !normName) {
      return;
    }
    directoryNameByEmail.set(normEmail, name.trim());
    const set = nameToEmails.get(normName) ?? new Set<string>();
    set.add(normEmail);
    nameToEmails.set(normName, set);
  };

  for (const member of clubDirectory) {
    indexName(member.name, member.unc_email);
  }
  for (const member of existingTermMemberships) {
    const normEmail = normalizeUncEmail(member.unc_email);
    termByEmail.set(normEmail, member);
    indexName(member.name, normEmail);
  }

  const toCreate: CsvImportCreateItem[] = [];
  const toUpgrade: CsvImportUpgradeItem[] = [];
  const unchanged: CsvImportUnchangedItem[] = [];
  const unmatched: CsvImportUnmatchedItem[] = [];
  const seenEmails = new Set<string>();

  const getCell = (row: readonly string[], col: number | null): string =>
    col !== null && col >= 0 && col < row.length ? (row[col] ?? '').trim() : '';

  for (let idx = 0; idx < rows.length; idx += 1) {
    const row = rows[idx];
    const rowNumber = idx + 2;

    if (row.every((cell) => cell.trim() === '')) {
      continue;
    }

    const rawName = getCell(row, mapping.name).replace(/\s+/g, ' ').trim();
    const rawEmail = getCell(row, mapping.email);

    let resolvedEmail: string | null = null;

    if (rawEmail) {
      const normalized = normalizeUncEmail(rawEmail);
      if (!VALID_EMAIL_REGEX.test(normalized) || !normalized.endsWith('@unc.edu')) {
        unmatched.push({
          rowNumber,
          rawName,
          rawEmail,
          reason: 'Invalid or non-@unc.edu email address',
        });
        continue;
      }
      resolvedEmail = normalized;
    } else {
      if (!rawName) {
        unmatched.push({
          rowNumber,
          rawName,
          rawEmail,
          reason: 'Missing both name and email',
        });
        continue;
      }

      const matches = nameToEmails.get(normalizeMemberNameKey(rawName));
      if (!matches || matches.size === 0) {
        unmatched.push({
          rowNumber,
          rawName,
          rawEmail,
          reason:
            mapping.email === null
              ? 'Email-less sheet: no exact member name match in database'
              : 'Missing email and no exact member name match in database',
        });
        continue;
      }

      if (matches.size > 1) {
        unmatched.push({
          rowNumber,
          rawName,
          rawEmail,
          reason: `Ambiguous duplicate name matches ${matches.size} members (${[...matches].join(', ')})`,
        });
        continue;
      }

      resolvedEmail = [...matches][0];
    }

    if (seenEmails.has(resolvedEmail)) {
      unmatched.push({
        rowNumber,
        rawName,
        rawEmail: resolvedEmail,
        reason: 'Duplicate member row in CSV',
      });
      continue;
    }
    seenEmails.add(resolvedEmail);

    const parsedDues = parseCsvDuesLabel(getCell(row, mapping.dues));
    const parsedDse = parseCsvDseLabel(getCell(row, mapping.dseStatus));
    const parsedGroupMe = parseCsvBooleanInvite(
      getCell(row, mapping.groupmeInvited),
    );
    const parsedTeamReach = parseCsvBooleanInvite(
      getCell(row, mapping.teamreachInvited),
    );

    const existing = termByEmail.get(resolvedEmail);

    if (!existing) {
      const resolvedName =
        rawName || directoryNameByEmail.get(resolvedEmail) || '';
      if (!resolvedName) {
        unmatched.push({
          rowNumber,
          rawName,
          rawEmail: resolvedEmail,
          reason: 'New member row is missing a Name',
        });
        continue;
      }

      const initialDuesStatus: DuesStatus = parsedDues.dues_status ?? 'unpaid';
      const initialDuesSource: DuesSource | null =
        initialDuesStatus === 'paid'
          ? (parsedDues.dues_source ?? 'manual')
          : null;

      toCreate.push({
        rowNumber,
        unc_email: resolvedEmail,
        name: resolvedName,
        dse_status: parsedDse ?? 'not_present',
        dues_status: initialDuesStatus,
        dues_source: initialDuesSource,
        groupme_invited: parsedGroupMe ?? false,
        teamreach_invited: parsedTeamReach ?? false,
      });
      continue;
    }

    const patch: CsvImportUpgradePatch = {};
    const changes: string[] = [];

    if (parsedDse && parsedDse !== existing.dse_status) {
      if (
        existing.dse_status !== 'Approved-Active' ||
        allowOverwriteApprovedDse
      ) {
        patch.dse_status = parsedDse;
        changes.push(`dse_status: ${existing.dse_status} → ${parsedDse}`);
      }
    }

    if (parsedDues.dues_status) {
      const isExistingSettled =
        existing.dues_status === 'paid' || existing.dues_status === 'exempt';

      if (parsedDues.dues_status === 'unpaid') {
        if (isExistingSettled && allowDowngrade) {
          patch.dues_status = 'unpaid';
          patch.dues_source = null;
          changes.push(`dues_status: ${existing.dues_status} → unpaid`);
        }
      } else if (parsedDues.dues_status === 'exempt') {
        if (existing.dues_status === 'unpaid' || (existing.dues_status === 'paid' && allowDowngrade)) {
          patch.dues_status = 'exempt';
          patch.dues_source = null;
          changes.push(`dues_status: ${existing.dues_status} → exempt`);
        }
      } else if (parsedDues.dues_status === 'paid') {
        if (existing.dues_status !== 'paid') {
          const nextSource = parsedDues.dues_source ?? 'manual';
          patch.dues_status = 'paid';
          patch.dues_source = nextSource;
          changes.push(
            `dues: ${existing.dues_status} → paid (${nextSource})`,
          );
        } else {
          const nextSource = parsedDues.dues_source;
          const shouldRefineSource =
            nextSource !== null &&
            existing.dues_source !== nextSource &&
            (existing.dues_source === null ||
              (nextSource !== 'manual' && existing.dues_source !== 'dueflow'));
          if (shouldRefineSource) {
            patch.dues_source = nextSource;
            changes.push(
              `dues_source: ${existing.dues_source ?? 'none'} → ${nextSource}`,
            );
          }
        }
      }
    }

    if (parsedGroupMe !== null && parsedGroupMe !== existing.groupme_invited) {
      patch.groupme_invited = parsedGroupMe;
      changes.push(
        `groupme_invited: ${existing.groupme_invited} → ${parsedGroupMe}`,
      );
    }

    if (
      parsedTeamReach !== null &&
      parsedTeamReach !== existing.teamreach_invited
    ) {
      patch.teamreach_invited = parsedTeamReach;
      changes.push(
        `teamreach_invited: ${existing.teamreach_invited} → ${parsedTeamReach}`,
      );
    }

    if (changes.length === 0) {
      unchanged.push({
        rowNumber,
        unc_email: existing.unc_email,
        name: existing.name,
      });
    } else {
      toUpgrade.push({
        rowNumber,
        unc_email: existing.unc_email,
        name: existing.name,
        patch,
        changes,
      });
    }
  }

  return { toCreate, toUpgrade, unchanged, unmatched };
}
