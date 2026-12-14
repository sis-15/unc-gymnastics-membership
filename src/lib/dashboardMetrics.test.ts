import { describe, expect, it } from 'vitest';
import type { CurrentTermMembership } from '../types/database';
import {
  computeDashboardSummary,
  filterMembers,
  getExceptionBadges,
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
    plan_type: null,
    amount_paid: null,
    last_dse_sync: '2026-12-10T00:00:00Z',
    dues_required: true,
    is_active: true,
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
});
