import { clubLinks, type ChatChannelConfig } from '../config/clubLinks';
import type { CompetitionMember, CurrentTermMembership } from '../types/database';
import { getDuesSourceLabel } from './dashboardMetrics';

const FORMULA_PREFIX_REGEX = /^[\t\r ]*[=+\-@]/;
const NEEDS_QUOTES_REGEX = /[,"\r\n]/;

/**
 * Neutralizes spreadsheet formula prefixes (`=`, `+`, `-`, `@`) and applies
 * RFC 4180 cell quoting when commas, quotes, or newlines are present.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  let str = String(value);
  if (FORMULA_PREFIX_REGEX.test(str)) {
    str = `'${str}`;
  }

  if (NEEDS_QUOTES_REGEX.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

/**
 * Serializes headers and data rows into an RFC 4180 CSV string (`\r\n` line endings).
 */
export function serializeCsv(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[],
): string {
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

/**
 * Parses an RFC 4180 CSV string (supports quoted fields, escaped quotes `""`,
 * embedded commas/newlines, CRLF/LF line endings, and UTF-8 BOM).
 */
export function parseCsv(rawCsv: string): {
  headers: string[];
  rows: string[][];
} {
  const input = rawCsv.replace(/^\uFEFF/, '');
  if (!input.trim()) {
    throw new Error('CSV file is empty.');
  }

  const parsedRows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }

    if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      currentField = '';
      if (currentRow.some((cell) => cell.trim() !== '')) {
        parsedRows.push(currentRow);
      }
      currentRow = [];
      continue;
    }

    currentField += ch;
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unclosed quoted field.');
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.trim() !== '')) {
    parsedRows.push(currentRow);
  }

  if (parsedRows.length === 0) {
    throw new Error('CSV file contains no header row.');
  }

  const headers = parsedRows[0].map((cell) => cell.trim());
  const rows = parsedRows.slice(1).map((row) =>
    headers.map((_, colIdx) => (row[colIdx] ?? '').trim()),
  );

  return { headers, rows };
}

/**
 * Serializes the main `/admin` member roster view cleanly for CSV download,
 * outputting invite columns dynamically for the currently enabled chat channels.
 */
export function serializeMainRosterCsv(
  members: readonly CurrentTermMembership[],
  chatChannels: readonly Pick<ChatChannelConfig, 'label' | 'inviteField'>[] = clubLinks.chatChannels,
): string {
  return serializeCsv(
    [
      'Name',
      'UNC Email',
      'DSE Status',
      'Dues Status',
      'Dues Source',
      ...chatChannels.map((channel) => `${channel.label} Invited`),
    ],
    members.map((member) => [
      member.name,
      member.unc_email,
      member.dse_status,
      member.dues_status,
      member.dues_status === 'paid'
        ? getDuesSourceLabel(member.dues_source)
        : '',
      ...chatChannels.map((channel) =>
        member[channel.inviteField] ? 'Yes' : 'No',
      ),
    ]),
  );
}

/**
 * Serializes a competition meet roster cleanly for CSV download.
 */
export function serializeCompetitionRosterCsv(
  members: readonly CompetitionMember[],
): string {
  return serializeCsv(
    ['Name', 'UNC Email', 'Events', 'Payment Status', 'Amount Paid', 'Notes'],
    members.map((row) => [
      row.member_name || row.unc_email,
      row.unc_email,
      row.events.join('; '),
      row.payment_status,
      row.amount_paid !== null ? row.amount_paid.toFixed(2) : '',
      row.notes ?? '',
    ]),
  );
}

export function slugifyFilenamePart(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'export';
}

export function getLocalDateStamp(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
