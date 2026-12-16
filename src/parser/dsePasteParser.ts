import { normalizeUncEmail } from '../lib/email';
import type {
  ComplianceParseResult,
  ComplianceSource,
  NormalizedDseRecord,
  ParseWarning,
} from './ComplianceSource';

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;

const KNOWN_STATUSES = [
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
] as const;

const STATUS_REGEX = new RegExp(
  `(?:^|\\b)(${KNOWN_STATUSES.join('|')})(?:\\b|$)`,
  'i',
);

const CANONICAL_STATUS_BY_LOWER = new Map<string, string>(
  KNOWN_STATUSES.map((status) => [status.toLowerCase(), status]),
);

const HEADER_CELL_REGEX =
  /^(?:(?:member|full|first|last)\s*)?name$|^(?:unc\s*)?e-?mail(?:\s*address)?$|^(?:dse\s*)?status$|^(?:grade|class|year)$|^roles?$|^phone(?:\s*number)?$/i;

function isHeaderRow(cells: string[], email: string | null, status: string | null): boolean {
  if (email !== null || status !== null) {
    return false;
  }

  let headerMatches = 0;
  for (const cell of cells) {
    if (HEADER_CELL_REGEX.test(cell.trim())) {
      headerMatches += 1;
    }
  }
  return headerMatches >= 2;
}

function extractEmail(cells: string[]): string | null {
  for (const cell of cells) {
    const match = EMAIL_REGEX.exec(cell);
    if (match) {
      return normalizeUncEmail(match[0]);
    }
  }
  return null;
}

function extractStatus(cells: string[]): string | null {
  for (const cell of cells) {
    const match = STATUS_REGEX.exec(cell);
    if (match) {
      return CANONICAL_STATUS_BY_LOWER.get(match[1].toLowerCase()) ?? match[1];
    }
  }
  return null;
}

/**
 * Parses tab-separated roster rows copied from the DSE web interface.
 * Column order after index 0 (Name) is ignored because missing roles/phones shift cells.
 */
export class DsePasteSource implements ComplianceSource {
  parse(rawInput: string): ComplianceParseResult {
    const records: NormalizedDseRecord[] = [];
    const warnings: ParseWarning[] = [];
    const seenEmails = new Set<string>();
    let duplicates = 0;

    const lines = rawInput.split(/\r?\n/);

    for (let index = 0; index < lines.length; index += 1) {
      const rawLine = lines[index];
      if (rawLine.trim() === '') {
        continue;
      }

      const lineNumber = index + 1;
      const cells = rawLine.split('\t').map((cell) => cell.trim());
      const name = (cells[0] ?? '').replace(/\s+/g, ' ').trim();
      const remainingCells = cells.slice(1);

      const email = extractEmail(remainingCells);
      const status = extractStatus(remainingCells);

      if (isHeaderRow(cells, email, status)) {
        continue;
      }

      if (!name) {
        warnings.push({
          lineNumber,
          rawLine,
          reason: 'Missing member name in column 0',
        });
        continue;
      }

      if (!email && !status) {
        warnings.push({
          lineNumber,
          rawLine,
          reason: 'Missing valid email and DSE status',
        });
        continue;
      }

      if (!email) {
        warnings.push({
          lineNumber,
          rawLine,
          reason: 'Missing valid email',
        });
        continue;
      }

      if (!status) {
        warnings.push({
          lineNumber,
          rawLine,
          reason: 'Missing DSE status',
        });
        continue;
      }

      if (seenEmails.has(email)) {
        duplicates += 1;
        continue;
      }

      seenEmails.add(email);
      records.push({
        unc_email: email,
        name,
        dse_status: status,
      });
    }

    return { records, duplicates, warnings };
  }
}
