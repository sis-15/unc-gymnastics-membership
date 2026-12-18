import { describe, expect, it } from 'vitest';
import { resolveChatChannels } from '../config/clubLinks';
import type { CurrentTermMembership } from '../types/database';
import {
  computeDashboardSummary,
  countRosterPresets,
  filterMembers,
  filterMembersByPreset,
  formatMemberEmailsForBcc,
  getDuesSourceLabel,
  getExceptionBadges,
  getNextSortConfig,
  prepareManualMemberInput,
  sortMembers,
} from './dashboardMetrics';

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
    dues_status: 'paid',
    dues_source: null,
    plan_type: null,
    amount_paid: null,
    last_dse_sync: '2026-12-10T00:00:00Z',
    dues_required: true,
    is_active: true,
    groupme_invited: false,
    teamreach_invited: false,
    ...overrides,
  };
}

describe('dashboardMetrics', () => {
  it('computes summary counts accurately', () => {
    const members: CurrentTermMembership[] = [
      makeMember({ id: '1', unc_email: 'a@unc.edu', is_active: true }),
      makeMember({
        id: '2',
        unc_email: 'b@unc.edu',
        dse_status: 'Pending',
        dues_status: 'unpaid',
        is_active: false,
      }),
      makeMember({
        id: '3',
        unc_email: 'c@unc.edu',
        dse_status: 'not_present',
        dues_status: 'paid',
        is_active: false,
      }),
    ];

    expect(computeDashboardSummary(members)).toEqual({
      totalMembers: 3,
      activeMembers: 1,
      dseIncomplete: 2,
      duesUnpaid: 1,
      exceptionsCount: 2,
    });
  });

  it('produces accurate exception badges for DSE and dues states', () => {
    expect(
      getExceptionBadges({
        dse_status: 'not_present',
        dues_status: 'unpaid',
        dues_required: true,
      }),
    ).toEqual([
      { kind: 'not_present', label: 'Not in latest DSE' },
      { kind: 'dues_unpaid', label: 'Dues unpaid' },
    ]);

    expect(
      getExceptionBadges({
        dse_status: 'Pending',
        dues_status: 'unpaid',
        dues_required: false,
      }),
    ).toEqual([{ kind: 'dse_incomplete', label: 'DSE incomplete (Pending)' }]);
  });

  it('filters members by name, unc_email, or linked payment_emails', () => {
    const members = [
      makeMember({
        id: '1',
        name: 'Jane Tarheel',
        unc_email: 'jane@unc.edu',
        payment_emails: ['parent@gmail.com'],
      }),
      makeMember({
        id: '2',
        name: 'Sam Ram',
        unc_email: 'sam@unc.edu',
        payment_emails: [],
      }),
    ];

    expect(filterMembers(members, 'parent@gmail')).toHaveLength(1);
    expect(filterMembers(members, 'sam')).toHaveLength(1);
    expect(filterMembers(members, '')).toHaveLength(2);
  });

  it('computes preset filter counts and filters cleared, needs_dues, needs_dse, and incomplete rows cleanly', () => {
    const members: CurrentTermMembership[] = [
      makeMember({
        id: '1',
        name: 'Cleared Paid',
        unc_email: 'cleared.paid@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'paid',
      }),
      makeMember({
        id: '2',
        name: 'Cleared Exempt',
        unc_email: 'cleared.exempt@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'exempt',
      }),
      makeMember({
        id: '3',
        name: 'Needs Dues',
        unc_email: 'needs.dues@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'unpaid',
      }),
      makeMember({
        id: '4',
        name: 'Needs DSE Paid',
        unc_email: 'needs.dse.paid@unc.edu',
        dse_status: 'Pending',
        dues_status: 'paid',
      }),
      makeMember({
        id: '5',
        name: 'Needs DSE Exempt',
        unc_email: 'needs.dse.exempt@unc.edu',
        dse_status: 'not_present',
        dues_status: 'exempt',
      }),
      makeMember({
        id: '6',
        name: 'Incomplete Both',
        unc_email: 'incomplete@unc.edu',
        dse_status: 'Disapproved',
        dues_status: 'unpaid',
      }),
    ];

    expect(countRosterPresets(members)).toEqual({
      all: 6,
      cleared: 2,
      needs_dues: 1,
      needs_dse: 2,
      needs_invite: 2,
      incomplete: 1,
    });

    const withInvites = members.map((m) =>
      m.id === '1'
        ? { ...m, groupme_invited: true, teamreach_invited: true }
        : m.id === '2'
          ? { ...m, groupme_invited: true, teamreach_invited: false }
          : m,
    );

    const bothChannels = resolveChatChannels({
      VITE_CHAT_CHANNELS: 'groupme,teamreach',
    });
    const groupMeOnly = resolveChatChannels({ VITE_CHAT_CHANNELS: 'groupme' });
    const teamReachOnly = resolveChatChannels({
      VITE_CHAT_CHANNELS: 'teamreach',
    });

    expect(countRosterPresets(withInvites, bothChannels).needs_invite).toBe(1);
    expect(
      filterMembersByPreset(withInvites, 'needs_invite', bothChannels).map(
        (m) => m.id,
      ),
    ).toEqual(['2']);

    // Under GroupMe-only, id '2' (groupme_invited: true) is no longer waiting for an invite
    expect(countRosterPresets(withInvites, groupMeOnly).needs_invite).toBe(0);
    expect(
      filterMembersByPreset(withInvites, 'needs_invite', groupMeOnly),
    ).toEqual([]);

    // Under TeamReach-only, id '2' (teamreach_invited: false) still needs an invite
    expect(countRosterPresets(withInvites, teamReachOnly).needs_invite).toBe(
      1,
    );
    expect(
      filterMembersByPreset(withInvites, 'needs_invite', teamReachOnly).map(
        (m) => m.id,
      ),
    ).toEqual(['2']);

    expect(filterMembersByPreset(members, 'all').map((m) => m.id)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);
    expect(filterMembersByPreset(members, 'cleared').map((m) => m.id)).toEqual([
      '1',
      '2',
    ]);
    expect(
      filterMembersByPreset(members, 'needs_dues').map((m) => m.id),
    ).toEqual(['3']);
    expect(
      filterMembersByPreset(members, 'needs_dse').map((m) => m.id),
    ).toEqual(['4', '5']);
    expect(
      filterMembersByPreset(members, 'incomplete').map((m) => m.id),
    ).toEqual(['6']);

    // Composes with text search
    const searched = filterMembers(members, 'exempt');
    expect(countRosterPresets(searched)).toEqual({
      all: 2,
      cleared: 1,
      needs_dues: 0,
      needs_dse: 1,
      needs_invite: 1,
      incomplete: 0,
    });
    expect(filterMembersByPreset(searched, 'needs_dse').map((m) => m.id)).toEqual([
      '5',
    ]);
  });

  it('sorts members by name, DSE status, and dues status with stable name tie-breaking', () => {
    const members: CurrentTermMembership[] = [
      makeMember({
        id: 'z',
        name: 'Zoe Tarheel',
        unc_email: 'zoe@unc.edu',
        dse_status: 'Pending',
        dues_status: 'unpaid',
      }),
      makeMember({
        id: 'a',
        name: 'Alex Heel',
        unc_email: 'alex@unc.edu',
        dse_status: 'not_present',
        dues_status: 'exempt',
      }),
      makeMember({
        id: 'b',
        name: 'bella Ram',
        unc_email: 'bella@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'paid',
      }),
      makeMember({
        id: 'c',
        name: 'Cara Blue',
        unc_email: 'cara@unc.edu',
        dse_status: 'Pending',
        dues_status: 'paid',
      }),
    ];

    expect(
      sortMembers(members, { field: 'name', direction: 'asc' }).map(
        (m) => m.id,
      ),
    ).toEqual(['a', 'b', 'c', 'z']);

    expect(
      sortMembers(members, { field: 'name', direction: 'desc' }).map(
        (m) => m.id,
      ),
    ).toEqual(['z', 'c', 'b', 'a']);

    // DSE status asc: Approved-Active -> Pending (tie-broken Cara then Zoe) -> not_present
    expect(
      sortMembers(members, { field: 'dse_status', direction: 'asc' }).map(
        (m) => m.id,
      ),
    ).toEqual(['b', 'c', 'z', 'a']);

    expect(
      sortMembers(members, { field: 'dse_status', direction: 'desc' }).map(
        (m) => m.id,
      ),
    ).toEqual(['a', 'c', 'z', 'b']);

    // Dues status asc: paid (bella, Cara) -> exempt (Alex) -> unpaid (Zoe)
    expect(
      sortMembers(members, { field: 'dues_status', direction: 'asc' }).map(
        (m) => m.id,
      ),
    ).toEqual(['b', 'c', 'a', 'z']);

    expect(
      sortMembers(members, { field: 'dues_status', direction: 'desc' }).map(
        (m) => m.id,
      ),
    ).toEqual(['z', 'a', 'b', 'c']);

    expect(
      getNextSortConfig({ field: 'name', direction: 'asc' }, 'name'),
    ).toEqual({ field: 'name', direction: 'desc' });
    expect(
      getNextSortConfig({ field: 'name', direction: 'desc' }, 'dse_status'),
    ).toEqual({ field: 'dse_status', direction: 'asc' });
  });

  it('deduplicates and formats visible @unc.edu emails for Gmail BCC', () => {
    const formatted = formatMemberEmailsForBcc([
      makeMember({ unc_email: 'Jane.Doe@UNC.EDU' }),
      makeMember({ unc_email: 'jane.doe@email.unc.edu' }),
      makeMember({ unc_email: 'sam.heel@ad.unc.edu' }),
      makeMember({ unc_email: '   ' }),
      makeMember({ unc_email: 'chris@unc.edu' }),
    ]);

    expect(formatted).toEqual({
      emails: ['jane.doe@unc.edu', 'sam.heel@unc.edu', 'chris@unc.edu'],
      text: 'jane.doe@unc.edu, sam.heel@unc.edu, chris@unc.edu',
      count: 3,
    });

    expect(formatMemberEmailsForBcc([])).toEqual({
      emails: [],
      text: '',
      count: 0,
    });
  });

  it('formats dues_source labels cleanly', () => {
    expect(getDuesSourceLabel('dueflow')).toBe('DueFlow');
    expect(getDuesSourceLabel('full_year')).toBe('Full Year');
    expect(getDuesSourceLabel('exec')).toBe('Exec');
    expect(getDuesSourceLabel('manual')).toBe('Manual');
    expect(getDuesSourceLabel(null)).toBe('Unspecified');
  });

  it('validates and normalizes manual member add inputs (@email/@ad/@live -> @unc.edu)', () => {
    expect(
      prepareManualMemberInput({
        name: '  Jane   Doe  ',
        unc_email: '  Jane.Doe@email.unc.edu ',
      }),
    ).toEqual({
      name: 'Jane Doe',
      unc_email: 'jane.doe@unc.edu',
      dse_status: 'not_present',
      dues_status: 'unpaid',
      dues_source: null,
    });

    expect(
      prepareManualMemberInput({
        name: 'Alex Tarheel',
        unc_email: 'alex@ad.unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'paid',
        dues_source: 'full_year',
      }),
    ).toEqual({
      name: 'Alex Tarheel',
      unc_email: 'alex@unc.edu',
      dse_status: 'Approved-Active',
      dues_status: 'paid',
      dues_source: 'full_year',
    });

    expect(
      prepareManualMemberInput({
        name: 'Sam Heel',
        unc_email: 'sam@live.unc.edu',
        dues_status: 'exempt',
        dues_source: 'exec',
      }),
    ).toEqual({
      name: 'Sam Heel',
      unc_email: 'sam@unc.edu',
      dse_status: 'not_present',
      dues_status: 'exempt',
      dues_source: null,
    });

    expect(() =>
      prepareManualMemberInput({ name: '   ', unc_email: 'jane@unc.edu' }),
    ).toThrow('Member name is required.');

    expect(() =>
      prepareManualMemberInput({ name: 'Jane', unc_email: 'jane@gmail.com' }),
    ).toThrow('Please enter a valid @unc.edu email address.');
  });
});
