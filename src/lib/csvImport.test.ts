import { describe, expect, it } from 'vitest';
import { resolveChatChannels } from '../config/clubLinks';
import type { CurrentTermMembership } from '../types/database';
import {
  autoDetectCsvColumns,
  parseCsvDuesLabel,
  planCsvImport,
} from './csvImport';

function makeMember(
  overrides: Partial<CurrentTermMembership> = {},
): CurrentTermMembership {
  return {
    id: '1',
    unc_email: 'member@unc.edu',
    name: 'Test Member',
    payment_emails: [],
    member_created_at: '2026-12-01T00:00:00Z',
    term_id: '2027-SPRING',
    dse_status: 'Approved-Active',
    dues_status: 'unpaid',
    dues_source: null,
    plan_type: null,
    amount_paid: null,
    last_dse_sync: null,
    dues_required: true,
    is_active: false,
    groupme_invited: false,
    teamreach_invited: false,
    ...overrides,
  };
}

describe('autoDetectCsvColumns & treasurer label parsing', () => {
  it('auto-detects standard and treasurer CSV column headers respecting active chat channels', () => {
    const headers = [
      'Full Name',
      'UNC Email',
      'Dues Coverage',
      'DSE Status',
      'GroupMe Invited',
      'TeamReach',
    ];

    expect(
      autoDetectCsvColumns(
        headers,
        resolveChatChannels({ VITE_CHAT_CHANNELS: 'groupme,teamreach' }),
      ),
    ).toEqual({
      name: 0,
      email: 1,
      dues: 2,
      dseStatus: 3,
      groupmeInvited: 4,
      teamreachInvited: 5,
    });

    expect(
      autoDetectCsvColumns(
        headers,
        resolveChatChannels({ VITE_CHAT_CHANNELS: 'teamreach' }),
      ),
    ).toEqual({
      name: 0,
      email: 1,
      dues: 2,
      dseStatus: 3,
      groupmeInvited: null,
      teamreachInvited: 5,
    });
  });

  it('maps treasurer labels accurately including Fall-only exclusion', () => {
    expect(parseCsvDuesLabel('Full Year')).toEqual({
      dues_status: 'paid',
      dues_source: 'full_year',
    });
    expect(parseCsvDuesLabel('Annual Membership')).toEqual({
      dues_status: 'paid',
      dues_source: 'full_year',
    });
    expect(parseCsvDuesLabel('Exec Board')).toEqual({
      dues_status: 'paid',
      dues_source: 'exec',
    });
    expect(parseCsvDuesLabel('Officer')).toEqual({
      dues_status: 'paid',
      dues_source: 'exec',
    });
    expect(parseCsvDuesLabel('Paid')).toEqual({
      dues_status: 'paid',
      dues_source: 'manual',
    });
    expect(parseCsvDuesLabel('Exempt')).toEqual({
      dues_status: 'exempt',
      dues_source: null,
    });
    expect(parseCsvDuesLabel('Fall Semester')).toMatchObject({
      dues_status: 'unpaid',
      dues_source: null,
    });
    expect(parseCsvDuesLabel('Fall Only')).toMatchObject({
      dues_status: 'unpaid',
      dues_source: null,
    });
  });
});

describe('planCsvImport', () => {
  it('normalizes @email/@ad/@live emails, creates new rows, upgrades unpaid, and respects no-downgrade & Approved-Active guardrails', () => {
    const existing: CurrentTermMembership[] = [
      makeMember({
        id: '1',
        name: 'Jane Doe',
        unc_email: 'jane.doe@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'unpaid',
      }),
      makeMember({
        id: '2',
        name: 'Already Paid',
        unc_email: 'paid.member@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'paid',
        dues_source: 'dueflow',
      }),
    ];

    const mapping = autoDetectCsvColumns([
      'Name',
      'Email',
      'Dues Coverage',
      'DSE Status',
      'GroupMe Invited',
    ]);

    const plan = planCsvImport(
      [
        // 1. Upgrades unpaid -> paid (full_year) and invite true, but keeps Approved-Active instead of Pending!
        ['Jane Doe', 'Jane.Doe@email.unc.edu', 'Full Year', 'Pending', 'Yes'],
        // 2. Existing paid member given Fall Only -> blocked from downgrading & Approved-Active untouched -> Unchanged
        [
          'Already Paid',
          'paid.member@ad.unc.edu',
          'Fall Only',
          'Disapproved',
          'No',
        ],
        // 3. Brand new member with @live.unc.edu & Exec dues
        [
          'New Exec',
          'new.exec@live.unc.edu',
          'Exec',
          'Approved-Active',
          'Yes',
        ],
      ],
      mapping,
      existing,
      [],
    );

    expect(plan.toCreate).toEqual([
      {
        rowNumber: 4,
        unc_email: 'new.exec@unc.edu',
        name: 'New Exec',
        dse_status: 'Approved-Active',
        dues_status: 'paid',
        dues_source: 'exec',
        groupme_invited: true,
        teamreach_invited: false,
      },
    ]);

    expect(plan.toUpgrade).toEqual([
      {
        rowNumber: 2,
        unc_email: 'jane.doe@unc.edu',
        name: 'Jane Doe',
        patch: {
          dues_status: 'paid',
          dues_source: 'full_year',
          groupme_invited: true,
        },
        changes: ['dues: unpaid → paid (full_year)', 'groupme_invited: false → true'],
      },
    ]);

    expect(plan.unchanged).toEqual([
      {
        rowNumber: 3,
        unc_email: 'paid.member@unc.edu',
        name: 'Already Paid',
      },
    ]);
    expect(plan.unmatched).toEqual([]);

    // Override mode allows downgrading & overwriting Approved-Active when explicitly checked
    const overridePlan = planCsvImport(
      [['Already Paid', 'paid.member@unc.edu', 'Unpaid', 'Disapproved', 'No']],
      mapping,
      existing,
      [],
      { allowDowngrade: true, allowOverwriteApprovedDse: true },
    );
    expect(overridePlan.toUpgrade).toHaveLength(1);
    expect(overridePlan.toUpgrade[0].patch).toEqual({
      dse_status: 'Disapproved',
      dues_status: 'unpaid',
      dues_source: null,
    });
  });

  it('supports email-less 2-column Name + Dues Coverage sheets and flags missing or ambiguous names without inventing emails', () => {
    const existing: CurrentTermMembership[] = [
      makeMember({
        id: '1',
        name: 'Unique Athlete',
        unc_email: 'unique@unc.edu',
        dues_status: 'unpaid',
      }),
    ];

    const clubDirectory = [
      { name: 'Unique Athlete', unc_email: 'unique@unc.edu' },
      { name: 'Jordan Lee', unc_email: 'jordan.1@unc.edu' },
      { name: 'Jordan Lee', unc_email: 'jordan.2@unc.edu' },
    ];

    const mapping = autoDetectCsvColumns(['Name', 'Dues Coverage']);
    expect(mapping.email).toBeNull();

    const plan = planCsvImport(
      [
        ['  unique   athlete ', 'Full Year'],
        ['Jordan Lee', 'Paid'], // Ambiguous duplicate name
        ['Ghost Person', 'Paid'], // Unmatched name
      ],
      mapping,
      existing,
      clubDirectory,
    );

    expect(plan.toCreate).toEqual([]);
    expect(plan.toUpgrade).toEqual([
      {
        rowNumber: 2,
        unc_email: 'unique@unc.edu',
        name: 'Unique Athlete',
        patch: {
          dues_status: 'paid',
          dues_source: 'full_year',
        },
        changes: ['dues: unpaid → paid (full_year)'],
      },
    ]);

    expect(plan.unmatched).toHaveLength(2);
    expect(plan.unmatched[0]).toMatchObject({
      rowNumber: 3,
      rawName: 'Jordan Lee',
    });
    expect(plan.unmatched[0].reason).toContain('Ambiguous duplicate name');
    expect(plan.unmatched[1]).toMatchObject({
      rowNumber: 4,
      rawName: 'Ghost Person',
    });
    expect(plan.unmatched[1].reason).toContain('no exact member name match');
  });
});
