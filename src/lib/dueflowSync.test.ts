import { describe, expect, it } from 'vitest';
import {
  buildDueFlowMemberEmailMap,
  normalizeDueFlowPayment,
  reconcileDueFlowPayments,
  type MemberLookupRow,
} from './dueflowSync';

const MEMBERS: MemberLookupRow[] = [
  {
    unc_email: 'jane.doe@unc.edu',
    payment_emails: [],
  },
  {
    unc_email: 'sam.heel@unc.edu',
    payment_emails: ['parent.heel@gmail.com'],
  },
];

describe('buildDueFlowMemberEmailMap', () => {
  it('builds a memberId -> normalized email lookup map from /v1/members records', () => {
    const map = buildDueFlowMemberEmailMap([
      { id: 'mem_1', email: '  Jane.Doe@UNC.EDU ' },
      { id: 'mem_2', email: 'PARENT.HEEL@gmail.com' },
      { id: 'mem_invalid', email: 'not-an-email' },
      { id: '', email: 'missing@unc.edu' },
    ]);

    expect(map.get('mem_1')).toBe('jane.doe@unc.edu');
    expect(map.get('mem_2')).toBe('parent.heel@gmail.com');
    expect(map.size).toBe(2);
  });
});

describe('normalizeDueFlowPayment', () => {
  it('resolves memberId -> email and parses DueFlow camelCase fields and dollar strings', () => {
    const memberEmailsById = buildDueFlowMemberEmailMap([
      { id: 'mem_100', email: 'Jane.Doe@UNC.EDU' },
    ]);

    const payment = normalizeDueFlowPayment(
      {
        id: 'pay_100',
        memberId: 'mem_100',
        status: 'paid',
        amount: '45.00',
        paidAt: '2027-01-15T18:30:00Z',
        paidToDate: '2027-05-15T00:00:00Z',
        description: 'Spring 2027 Semester Dues',
      },
      { memberEmailsById, termStartDate: '2027-01-01' },
    );

    expect(payment).toEqual({
      dueflow_payment_id: 'pay_100',
      member_id: 'mem_100',
      payer_email: 'jane.doe@unc.edu',
      unc_email_input: null,
      amount_paid: 45,
      plan_type: 'semester',
      paid_at: '2027-01-15T18:30:00.000Z',
      paid_to_date: '2027-05-15T00:00:00.000Z',
    });
  });

  it('falls back to direct email/custom UNC email fields when memberId is not in map', () => {
    const payment = normalizeDueFlowPayment({
      id: 'pay_fallback',
      memberId: 'mem_unknown',
      status: 'paid',
      amount: '75.00',
      paidAt: '2027-01-16T10:00:00Z',
      payer_email: 'Parent@Gmail.com',
      custom_fields: [{ label: 'UNC Email', value: 'Jane.Doe@UNC.EDU' }],
      description: 'Annual Club Membership',
    });

    expect(payment).toEqual({
      dueflow_payment_id: 'pay_fallback',
      member_id: 'mem_unknown',
      payer_email: 'parent@gmail.com',
      unc_email_input: 'jane.doe@unc.edu',
      amount_paid: 75,
      plan_type: 'annual',
      paid_at: '2027-01-16T10:00:00.000Z',
      paid_to_date: null,
    });
  });

  it('skips payments whose paidAt is earlier than the active term start_date', () => {
    const memberEmailsById = buildDueFlowMemberEmailMap([
      { id: 'mem_1', email: 'jane.doe@unc.edu' },
    ]);

    expect(
      normalizeDueFlowPayment(
        {
          id: 'pay_dec_test',
          memberId: 'mem_1',
          status: 'paid',
          amount: '45.00',
          paidAt: '2026-12-14T23:59:59Z',
          description: 'December test charge',
        },
        { memberEmailsById, termStartDate: '2027-01-01' },
      ),
    ).toBeNull();

    expect(
      normalizeDueFlowPayment(
        {
          id: 'pay_on_start_date',
          memberId: 'mem_1',
          status: 'paid',
          amount: '45.00',
          paidAt: '2027-01-01T00:00:00Z',
          description: 'Spring Semester Dues',
        },
        { memberEmailsById, termStartDate: '2027-01-01' },
      ),
    ).not.toBeNull();
  });

  it('ignores non-paid and refunded payments', () => {
    expect(
      normalizeDueFlowPayment({
        id: 'pay_refunded',
        status: 'refunded',
        payer_email: 'jane.doe@unc.edu',
      }),
    ).toBeNull();

    expect(
      normalizeDueFlowPayment({
        id: 'pay_partial_refund',
        status: 'paid',
        refunded: true,
        payer_email: 'jane.doe@unc.edu',
      }),
    ).toBeNull();

    expect(
      normalizeDueFlowPayment({
        id: 'pay_pending',
        status: 'pending',
        payer_email: 'jane.doe@unc.edu',
      }),
    ).toBeNull();
  });
});

describe('reconcileDueFlowPayments', () => {
  it('resolves memberId, matches unc_email then payment_emails, skips pre-term & non-paid, and parks unmatched', () => {
    const memberEmailsById = buildDueFlowMemberEmailMap([
      { id: 'df_jane', email: 'jane.doe@unc.edu' },
      { id: 'df_parent', email: 'PARENT.HEEL@gmail.com' },
      { id: 'df_stray', email: 'unknown.payer@gmail.com' },
    ]);

    const result = reconcileDueFlowPayments(
      [
        // 1. Matched directly via memberId -> jane.doe@unc.edu
        {
          id: 'pay_1',
          memberId: 'df_jane',
          status: 'paid',
          amount: '75.00',
          paidAt: '2027-01-10T12:00:00Z',
          description: 'Annual Club Dues',
        },
        // 2. Matched via memberId -> parent.heel@gmail.com -> payment_emails fallback
        {
          id: 'pay_2',
          memberId: 'df_parent',
          status: 'paid',
          amount: '45.00',
          paidAt: '2027-01-11T12:00:00Z',
          description: 'Spring Semester Dues',
        },
        // 3. Unmatched stray payment resolved via memberId
        {
          id: 'pay_3',
          memberId: 'df_stray',
          status: 'paid',
          amount: '45.00',
          paidAt: '2027-01-12T12:00:00Z',
        },
        // 4. Pre-term payment -> skipped
        {
          id: 'pay_old',
          memberId: 'df_jane',
          status: 'paid',
          amount: '45.00',
          paidAt: '2026-12-10T12:00:00Z',
          description: 'Old test payment',
        },
        // 5. Refunded payment -> skipped
        {
          id: 'pay_4',
          memberId: 'df_jane',
          status: 'refunded',
          amount: '45.00',
          paidAt: '2027-01-13T12:00:00Z',
        },
      ],
      MEMBERS,
      { memberEmailsById, termStartDate: '2027-01-01' },
    );

    expect(result.processed).toBe(5);
    expect(result.skipped).toBe(2);
    expect(result.matched).toHaveLength(2);
    expect(result.matched[0]).toMatchObject({
      unc_email: 'jane.doe@unc.edu',
      matched_via: 'unc_email',
      payment: {
        dueflow_payment_id: 'pay_1',
        member_id: 'df_jane',
        amount_paid: 75,
        plan_type: 'annual',
      },
    });
    expect(result.matched[1]).toMatchObject({
      unc_email: 'sam.heel@unc.edu',
      matched_via: 'payment_emails',
      payment: {
        dueflow_payment_id: 'pay_2',
        member_id: 'df_parent',
        amount_paid: 45,
        plan_type: 'semester',
      },
    });
    expect(result.unmatched).toEqual([
      {
        dueflow_payment_id: 'pay_3',
        payer_email: 'unknown.payer@gmail.com',
        amount_paid: 45,
        plan_type: null,
        paid_at: '2027-01-12T12:00:00.000Z',
      },
    ]);
  });
});
