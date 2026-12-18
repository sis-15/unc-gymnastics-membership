import { describe, expect, it } from 'vitest';
import { resolveChatChannels } from '../config/clubLinks';
import type { CompetitionMember, CurrentTermMembership } from '../types/database';
import {
  escapeCsvCell,
  parseCsv,
  serializeCompetitionRosterCsv,
  serializeMainRosterCsv,
  slugifyFilenamePart,
} from './csvUtils';

describe('escapeCsvCell & RFC 4180 serialization', () => {
  it('quotes commas, double quotes, and embedded newlines properly', () => {
    expect(escapeCsvCell('Jane Doe')).toBe('Jane Doe');
    expect(escapeCsvCell('Doe, Jane')).toBe('"Doe, Jane"');
    expect(escapeCsvCell('She said "hello"')).toBe('"She said ""hello"""');
    expect(escapeCsvCell('Line 1\nLine 2')).toBe('"Line 1\nLine 2"');
    expect(escapeCsvCell(null)).toBe('');
  });

  it('neutralizes spreadsheet formula prefixes =, +, -, @', () => {
    expect(escapeCsvCell('=1+1')).toBe("'=1+1");
    expect(escapeCsvCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(escapeCsvCell('-cmd|calc')).toBe("'-cmd|calc");
    expect(escapeCsvCell('@handle, extra')).toBe('"\'@handle, extra"');
  });

  it('parses RFC 4180 CSV with BOM, quoted commas/newlines, and escaped quotes', () => {
    const csv =
      '\uFEFF"Name","UNC Email","Notes"\r\n"Doe, Jane","jane@unc.edu","Line 1\n""Quoted"" text"\r\n';
    expect(parseCsv(csv)).toEqual({
      headers: ['Name', 'UNC Email', 'Notes'],
      rows: [['Doe, Jane', 'jane@unc.edu', 'Line 1\n"Quoted" text']],
    });
  });

  it('serializes main roster and competition roster CSVs cleanly', () => {
    const member: CurrentTermMembership = {
      id: '1',
      unc_email: 'jane@unc.edu',
      name: 'Jane Doe',
      payment_emails: [],
      member_created_at: '2026-12-01T00:00:00Z',
      term_id: '2027-SPRING',
      dse_status: 'Approved-Active',
      dues_status: 'paid',
      dues_source: 'full_year',
      plan_type: 'annual',
      amount_paid: 80,
      last_dse_sync: null,
      dues_required: true,
      is_active: true,
      groupme_invited: true,
      teamreach_invited: false,
    };

    expect(
      serializeMainRosterCsv(
        [member],
        resolveChatChannels({ VITE_CHAT_CHANNELS: 'groupme,teamreach' }),
      ),
    ).toBe(
      [
        'Name,UNC Email,DSE Status,Dues Status,Dues Source,GroupMe Invited,TeamReach Invited',
        'Jane Doe,jane@unc.edu,Approved-Active,paid,Full Year,Yes,No',
      ].join('\r\n'),
    );

    expect(
      serializeMainRosterCsv(
        [member],
        resolveChatChannels({ VITE_CHAT_CHANNELS: 'groupme' }),
      ),
    ).toBe(
      [
        'Name,UNC Email,DSE Status,Dues Status,Dues Source,GroupMe Invited',
        'Jane Doe,jane@unc.edu,Approved-Active,paid,Full Year,Yes',
      ].join('\r\n'),
    );

    const compMember: CompetitionMember = {
      id: 'cm-1',
      competition_id: 'comp-1',
      unc_email: 'alex@unc.edu',
      member_name: 'Alex Tarheel',
      payment_status: 'paid',
      amount_paid: 35,
      events: ['Floor', 'Vault'],
      notes: '=Unsafe note',
    };

    expect(serializeCompetitionRosterCsv([compMember])).toBe(
      [
        'Name,UNC Email,Events,Payment Status,Amount Paid,Notes',
        "Alex Tarheel,alex@unc.edu,Floor; Vault,paid,35.00,'=Unsafe note",
      ].join('\r\n'),
    );

    expect(slugifyFilenamePart('Carolina Classic 2027!')).toBe(
      'carolina-classic-2027',
    );
  });
});
