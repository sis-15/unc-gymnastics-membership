import { describe, expect, it } from 'vitest';
import type { NormalizedDseRecord } from './ComplianceSource';
import { diffRoster, type ExistingTermMembership } from './diffRoster';

describe('diffRoster', () => {
  it('computes inserts, updates, status changes, and missingFromImport as not_present', () => {
    const existing: ExistingTermMembership[] = [
      {
        unc_email: 'unchanged@unc.edu',
        name: 'Unchanged Member',
        dse_status: 'Approved-Active',
      },
      {
        unc_email: 'upgraded@unc.edu',
        name: 'Upgraded Member',
        dse_status: 'Pending',
      },
      {
        unc_email: 'missing@unc.edu',
        name: 'Missing Member',
        dse_status: 'Approved-Active',
      },
      {
        unc_email: 'already.missing@unc.edu',
        name: 'Already Missing',
        dse_status: 'not_present',
      },
    ];

    const parsed: NormalizedDseRecord[] = [
      {
        unc_email: 'UNCHANGED@unc.edu',
        name: 'Unchanged Member',
        dse_status: 'Approved-Active',
      },
      {
        unc_email: 'upgraded@unc.edu',
        name: 'Upgraded Member',
        dse_status: 'Approved-Active',
      },
      {
        unc_email: 'brand.new@unc.edu',
        name: 'Brand New',
        dse_status: 'Pending',
      },
    ];

    const diff = diffRoster(parsed, existing);

    expect(diff.toInsert).toEqual([
      {
        unc_email: 'brand.new@unc.edu',
        name: 'Brand New',
        dse_status: 'Pending',
      },
    ]);

    expect(diff.toUpdate).toEqual([
      {
        unc_email: 'unchanged@unc.edu',
        name: 'Unchanged Member',
        dse_status: 'Approved-Active',
      },
      {
        unc_email: 'upgraded@unc.edu',
        name: 'Upgraded Member',
        dse_status: 'Approved-Active',
      },
    ]);

    expect(diff.missingFromImport).toEqual([
      {
        unc_email: 'missing@unc.edu',
        name: 'Missing Member',
        previous_status: 'Approved-Active',
        new_status: 'not_present',
      },
      {
        unc_email: 'already.missing@unc.edu',
        name: 'Already Missing',
        previous_status: 'not_present',
        new_status: 'not_present',
      },
    ]);

    expect(diff.statusChanges).toEqual([
      {
        unc_email: 'upgraded@unc.edu',
        name: 'Upgraded Member',
        previous_status: 'Pending',
        new_status: 'Approved-Active',
      },
      {
        unc_email: 'missing@unc.edu',
        name: 'Missing Member',
        previous_status: 'Approved-Active',
        new_status: 'not_present',
      },
    ]);
  });

  it('tracks returning members transitioning from not_present back to Approved-Active', () => {
    const existing: ExistingTermMembership[] = [
      {
        unc_email: 'returning@unc.edu',
        name: 'Returning Member',
        dse_status: 'not_present',
      },
    ];
    const parsed: NormalizedDseRecord[] = [
      {
        unc_email: 'returning@unc.edu',
        name: 'Returning Member',
        dse_status: 'Approved-Active',
      },
    ];

    const diff = diffRoster(parsed, existing);

    expect(diff.toInsert).toEqual([]);
    expect(diff.toUpdate).toEqual(parsed);
    expect(diff.missingFromImport).toEqual([]);
    expect(diff.statusChanges).toEqual([
      {
        unc_email: 'returning@unc.edu',
        name: 'Returning Member',
        previous_status: 'not_present',
        new_status: 'Approved-Active',
      },
    ]);
  });
});
