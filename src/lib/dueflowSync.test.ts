import { describe, expect, it } from 'vitest';
import {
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

describe('normalizeDueFlowPayment', () => {
  it('extracts custom UNC email from array or object custom fields and normalizes amounts', () => {
    const payment = normalizeDueFlowPayment({
      id: 'pay_100',
      status: 'paid',
      amount_in_cents: 4500,
      paid_at: '2027-01-15T18:30:00Z',
      customer: { email: 'Parent@Gmail.com' },
      custom_fields: [{ label: 'UNC Email', value: '  Jane.Doe@UNC.EDU ' }],
      plan: { name: 'Spring Semester Dues' },
    });

    expect(payment).toEqual({
      dueflow_payment_id: 'pay_100',
      payer_email: 'parent@gmail.com',
      unc_email_input: 'jane.doe@unc.edu',
      amount_paid: 45,
      plan_type: 'semester',
      paid_at: '2027-01-15T18:30:00.000Z',
    });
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
  it('matches exact unc_email first, falls back to payment_emails, parks unmatched, and skips non-paid', () => {
    const result = reconcileDueFlowPayments(
      [
        // 1. Matched directly via custom UNC Email field even when payer_email differs
        {
          id: 'pay_1',
          status: 'succeeded',
          amount: 75,
          plan_type: 'annual',
          paid_at: '2027-01-10T12:00:00Z',
          payer_email: 'mom.doe@yahoo.com',
          custom_fields: { unc_email: 'jane.doe@unc.edu' },
        },
        // 2. Matched via payment_emails fallback when custom UNC field is missing
        {
          id: 'pay_2',
          status: 'paid',
          amount: '45.00',
          paid_at: '2027-01-11T12:00:00Z',
          payer_email: 'PARENT.HEEL@gmail.com',
          description: 'Semester dues',
        },
        // 3. Unmatched stray payment
        {
          id: 'pay_3',
          status: 'completed',
          amount: 45,
          paid_at: '2027-01-12T12:00:00Z',
          payer_email: 'unknown.payer@gmail.com',
        },
        // 4. Refunded payment -> skipped
        {
          id: 'pay_4',
          status: 'refunded',
          amount: 45,
          payer_email: 'jane.doe@unc.edu',
        },
      ],
      MEMBERS,
    );

    expect(result.processed).toBe(4);
    expect(result.skipped).toBe(1);
    expect(result.matched).toHaveLength(2);
    expect(result.matched[0]).toMatchObject({
      unc_email: 'jane.doe@unc.edu',
      matched_via: 'unc_email',
      payment: {
        dueflow_payment_id: 'pay_1',
        amount_paid: 75,
        plan_type: 'annual',
      },
    });
    expect(result.matched[1]).toMatchObject({
      unc_email: 'sam.heel@unc.edu',
      matched_via: 'payment_emails',
      payment: {
        dueflow_payment_id: 'pay_2',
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
