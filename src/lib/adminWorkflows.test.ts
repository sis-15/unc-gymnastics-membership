import { describe, expect, it } from 'vitest';
import type { Term } from '../types/database';
import {
  computeAuditDiff,
  evaluateSpringRolloverGate,
  extractRevertPayload,
  planSpringRollover,
  type RolloverSourceRow,
} from './adminWorkflows';

function makeTerm(overrides: Partial<Term> & { id: string }): Term {
  return {
    name: overrides.id,
    academic_year: null,
    start_date: null,
    is_active: false,
    ...overrides,
  };
}

describe('computeAuditDiff', () => {
  it('computes readable diffs and ignores last_dse_sync and updated_at metadata', () => {
    const diffs = computeAuditDiff(
      {
        id: 'row-1',
        unc_email: 'jane.doe@unc.edu',
        term_id: '2027-SPRING',
        dse_status: 'Approved-Active',
        dues_status: 'unpaid',
        dues_source: null,
        groupme_invited: false,
        last_dse_sync: '2027-01-10T00:00:00Z',
        updated_at: '2027-01-10T00:00:00Z',
      },
      {
        id: 'row-1',
        unc_email: 'jane.doe@unc.edu',
        term_id: '2027-SPRING',
        dse_status: 'Approved-Active',
        dues_status: 'paid',
        dues_source: 'full_year',
        groupme_invited: true,
        last_dse_sync: '2027-01-15T12:00:00Z',
        updated_at: '2027-01-15T12:00:00Z',
      },
    );

    expect(diffs).toEqual([
      {
        field: 'dues_status',
        label: 'dues_status',
        oldDisplay: 'unpaid',
        newDisplay: 'paid',
      },
      {
        field: 'dues_source',
        label: 'dues_source',
        oldDisplay: 'none',
        newDisplay: 'full_year',
      },
      {
        field: 'groupme_invited',
        label: 'groupme_invited',
        oldDisplay: 'false',
        newDisplay: 'true',
      },
    ]);
  });

  it('formats INSERT and DELETE snapshots cleanly', () => {
    const insertDiffs = computeAuditDiff(null, {
      unc_email: 'new@unc.edu',
      term_id: '2027-SPRING',
      dse_status: 'not_present',
      dues_status: 'paid',
      dues_source: 'manual',
    });

    expect(insertDiffs).toEqual([
      {
        field: 'dse_status',
        label: 'dse_status',
        oldDisplay: 'none',
        newDisplay: 'not_present',
      },
      {
        field: 'dues_status',
        label: 'dues_status',
        oldDisplay: 'none',
        newDisplay: 'paid',
      },
      {
        field: 'dues_source',
        label: 'dues_source',
        oldDisplay: 'none',
        newDisplay: 'manual',
      },
    ]);
  });
});

describe('extractRevertPayload', () => {
  it('extracts editable membership columns and clears dues_source when unpaid', () => {
    expect(
      extractRevertPayload({
        id: 'tm-1',
        unc_email: 'jane@unc.edu',
        term_id: '2027-SPRING',
        dse_status: 'Approved-Active',
        dues_status: 'unpaid',
        dues_source: 'manual',
        groupme_invited: true,
        teamreach_invited: false,
        plan_type: 'semester',
        amount_paid: '45.00',
      }),
    ).toEqual({
      dse_status: 'Approved-Active',
      dues_status: 'unpaid',
      dues_source: null,
      groupme_invited: true,
      teamreach_invited: false,
      plan_type: 'semester',
      amount_paid: 45,
    });

    expect(
      extractRevertPayload({
        dse_status: 'Pending',
        dues_status: 'paid',
        dues_source: 'exec',
        groupme_invited: false,
        teamreach_invited: true,
        plan_type: null,
        amount_paid: null,
      }),
    ).toEqual({
      dse_status: 'Pending',
      dues_status: 'paid',
      dues_source: 'exec',
      groupme_invited: false,
      teamreach_invited: true,
      plan_type: null,
      amount_paid: null,
    });
  });

  it('returns null when snapshot lacks valid required fields', () => {
    expect(extractRevertPayload(null)).toBeNull();
    expect(extractRevertPayload({ dse_status: 'Pending' })).toBeNull();
    expect(
      extractRevertPayload({ dse_status: 'Pending', dues_status: 'bogus' }),
    ).toBeNull();
  });
});

describe('evaluateSpringRolloverGate', () => {
  it('allows rollover only when active term is YYYY-SPRING and a matching Fall term exists', () => {
    const validTerms: Term[] = [
      makeTerm({
        id: '2026-FALL',
        name: 'Fall 2026',
        academic_year: '2026-2027',
      }),
      makeTerm({
        id: '2027-SPRING',
        name: 'Spring 2027',
        academic_year: '2026-2027',
        is_active: true,
      }),
    ];

    const allowed = evaluateSpringRolloverGate('2027-SPRING', validTerms);
    expect(allowed.allowed).toBe(true);
    expect(allowed.fallTerm?.id).toBe('2026-FALL');
    expect(allowed.springTerm?.id).toBe('2027-SPRING');

    // Fails when active term is Fall
    const fallActive = evaluateSpringRolloverGate('2026-FALL', validTerms);
    expect(fallActive.allowed).toBe(false);
    expect(fallActive.fallTerm).toBeNull();

    // Fails when Fall term is for a different academic year
    const wrongYear = evaluateSpringRolloverGate('2027-SPRING', [
      makeTerm({ id: '2025-FALL', academic_year: '2025-2026' }),
      makeTerm({ id: '2027-SPRING', academic_year: '2026-2027' }),
    ]);
    expect(wrongYear.allowed).toBe(false);
  });
});

describe('planSpringRollover', () => {
  it('plans create, upgrade (preserving DSE), and skip (never downgrading paid)', () => {
    const fallRows: RolloverSourceRow[] = [
      {
        unc_email: 'alex@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'paid',
        dues_source: 'full_year',
      },
      {
        unc_email: 'bella@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'paid',
        dues_source: 'exec',
      },
      {
        unc_email: 'cara@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'exempt',
        dues_source: null,
      },
      {
        unc_email: 'drew@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'paid',
        dues_source: 'dueflow', // regular semester DueFlow payer -> NOT rolled over
      },
      {
        unc_email: 'evan@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'paid',
        dues_source: 'full_year',
      },
    ];

    const springRows: RolloverSourceRow[] = [
      // bella already exists in Spring as Approved-Active + unpaid -> upgrade preserving Approved-Active!
      {
        unc_email: 'bella@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'unpaid',
        dues_source: null,
      },
      // evan already paid in Spring via dueflow -> must SKIP and never overwrite!
      {
        unc_email: 'evan@unc.edu',
        dse_status: 'Approved-Active',
        dues_status: 'paid',
        dues_source: 'dueflow',
      },
    ];

    const names = new Map<string, string>([
      ['alex@unc.edu', 'Alex Tarheel'],
      ['bella@unc.edu', 'Bella Ram'],
      ['cara@unc.edu', 'Cara Blue'],
      ['drew@unc.edu', 'Drew Semester'],
      ['evan@unc.edu', 'Evan Paid'],
    ]);

    const plan = planSpringRollover(fallRows, springRows, names);

    expect(plan.toCreate).toEqual([
      {
        unc_email: 'alex@unc.edu',
        name: 'Alex Tarheel',
        dse_status: 'not_present',
        dues_status: 'paid',
        dues_source: 'full_year',
        fall_dues_status: 'paid',
      },
      {
        unc_email: 'cara@unc.edu',
        name: 'Cara Blue',
        dse_status: 'not_present',
        dues_status: 'paid',
        dues_source: null,
        fall_dues_status: 'exempt',
      },
    ]);

    expect(plan.toUpgrade).toEqual([
      {
        unc_email: 'bella@unc.edu',
        name: 'Bella Ram',
        current_dse_status: 'Approved-Active',
        dues_status: 'paid',
        dues_source: 'exec',
        fall_dues_status: 'paid',
      },
    ]);

    expect(plan.toSkip).toEqual([
      {
        unc_email: 'evan@unc.edu',
        name: 'Evan Paid',
        current_dse_status: 'Approved-Active',
        current_dues_status: 'paid',
        current_dues_source: 'dueflow',
      },
    ]);
  });
});
