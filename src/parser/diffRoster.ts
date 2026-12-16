import { normalizeUncEmail } from '../lib/email';
import type { NormalizedDseRecord } from './ComplianceSource';

/**
 * Minimal existing term membership fields needed to compute a roster sync diff.
 */
export interface ExistingTermMembership {
  unc_email: string;
  dse_status: string;
  name?: string;
}

/**
 * Represents a DSE status transition detected during a roster diff.
 */
export interface RosterStatusChange {
  unc_email: string;
  name: string;
  previous_status: string;
  new_status: string;
}

/**
 * Member present in existing term_memberships but absent from the latest DSE import.
 * Flagged as `not_present` rather than deleted.
 */
export interface MissingFromImportRecord {
  unc_email: string;
  name: string;
  previous_status: string;
  new_status: 'not_present';
}

/**
 * Pure diff summary comparing parsed DSE records against existing term_memberships.
 */
export interface RosterDiffResult {
  toInsert: NormalizedDseRecord[];
  toUpdate: NormalizedDseRecord[];
  statusChanges: RosterStatusChange[];
  missingFromImport: MissingFromImportRecord[];
}

/**
 * Compares newly parsed DSE records against existing `term_memberships` for a term.
 * Never removes missing members; flags them as `not_present` in `missingFromImport`.
 */
export function diffRoster(
  parsedRecords: readonly NormalizedDseRecord[],
  existingMemberships: readonly ExistingTermMembership[],
): RosterDiffResult {
  const existingByEmail = new Map<string, ExistingTermMembership>();
  for (const existing of existingMemberships) {
    existingByEmail.set(normalizeUncEmail(existing.unc_email), existing);
  }

  const toInsert: NormalizedDseRecord[] = [];
  const toUpdate: NormalizedDseRecord[] = [];
  const statusChanges: RosterStatusChange[] = [];
  const missingFromImport: MissingFromImportRecord[] = [];
  const seenEmails = new Set<string>();

  for (const record of parsedRecords) {
    const email = normalizeUncEmail(record.unc_email);
    if (seenEmails.has(email)) {
      continue;
    }
    seenEmails.add(email);

    const normalizedRecord: NormalizedDseRecord = {
      unc_email: email,
      name: record.name,
      dse_status: record.dse_status,
    };

    const existing = existingByEmail.get(email);
    if (!existing) {
      toInsert.push(normalizedRecord);
      continue;
    }

    toUpdate.push(normalizedRecord);
    if (existing.dse_status !== normalizedRecord.dse_status) {
      statusChanges.push({
        unc_email: email,
        name: normalizedRecord.name,
        previous_status: existing.dse_status,
        new_status: normalizedRecord.dse_status,
      });
    }
  }

  for (const [email, existing] of existingByEmail.entries()) {
    if (seenEmails.has(email)) {
      continue;
    }

    missingFromImport.push({
      unc_email: email,
      name: existing.name ?? '',
      previous_status: existing.dse_status,
      new_status: 'not_present',
    });

    if (existing.dse_status !== 'not_present') {
      statusChanges.push({
        unc_email: email,
        name: existing.name ?? '',
        previous_status: existing.dse_status,
        new_status: 'not_present',
      });
    }
  }

  return {
    toInsert,
    toUpdate,
    statusChanges,
    missingFromImport,
  };
}
