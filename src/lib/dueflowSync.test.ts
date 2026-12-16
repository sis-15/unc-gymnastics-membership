import { describe, expect, it } from 'vitest';
import {
  buildDueFlowMemberEmailMap,
  normalizeDueFlowPayment,
  normalizeDueFlowStoreOrder,
  reconcileDueFlowAll,
  reconcileDueFlowPayments,
  reconcileDueFlowStoreOrders,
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

describe('normalizeDueFlowStoreOrder', () => {
  it('prioritizes @unc.edu custom fields on the order or its line items over Apple Pay / Gmail buyerEmail', () => {
    const order = normalizeDueFlowStoreOrder(
      {
        id: 'ord_1',
        status: 'completed',
        totalAmount: '45.00',
        createdAt: '2027-01-12T15:00:00Z',
        buyerEmail: 'apple.pay.user@icloud.com',
        items: [
          {
            name: 'Spring 2027 Semester Dues',
            customFields: [
              { label: 'Student Email', value: '  Jane.Doe@UNC.EDU ' },
            ],
          },
        ],
      },
      { termStartDate: '2027-01-01' },
    );

    expect(order).toMatchObject({
      dueflow_payment_id: 'ord_1',
      payer_email: 'jane.doe@unc.edu',
      unc_email_input: 'jane.doe@unc.edu',
      candidate_emails: ['jane.doe@unc.edu', 'apple.pay.user@icloud.com'],
      amount_paid: 45,
      plan_type: 'semester',
      paid_at: '2027-01-12T15:00:00.000Z',
    });
  });

  it('falls back to buyerEmail and then memberId lookup when custom @unc.edu field is absent', () => {
    const memberEmailsById = buildDueFlowMemberEmailMap([
      { id: 'df_jane', email: 'jane.doe@unc.edu' },
    ]);

    const guestOrder = normalizeDueFlowStoreOrder({
      id: 'ord_guest',
      status: 'paid',
      amount: '80.00',
      paidAt: '2027-01-14T10:00:00Z',
      buyer: { email: 'Parent.Heel@gmail.com' },
      items: [{ title: 'Annual Membership' }],
    });

    expect(guestOrder).toMatchObject({
      dueflow_payment_id: 'ord_guest',
      payer_email: 'parent.heel@gmail.com',
      amount_paid: 80,
      plan_type: 'annual',
    });

    const memberOrder = normalizeDueFlowStoreOrder(
      {
        id: 'ord_member',
        status: 'paid',
        amount: '45.00',
        createdAt: '2027-01-14T11:00:00Z',
        memberId: 'df_jane',
      },
      { memberEmailsById },
    );

    expect(memberOrder).toMatchObject({
      dueflow_payment_id: 'ord_member',
      member_id: 'df_jane',
      payer_email: 'jane.doe@unc.edu',
    });
  });

  it('skips pending, cancelled, refunded, or pre-term store orders', () => {
    expect(
      normalizeDueFlowStoreOrder(
        {
          id: 'ord_pending',
          status: 'pending',
          buyerEmail: 'jane.doe@unc.edu',
          createdAt: '2027-01-12T15:00:00Z',
        },
        { termStartDate: '2027-01-01' },
      ),
    ).toBeNull();

    expect(
      normalizeDueFlowStoreOrder(
        {
          id: 'ord_cancelled',
          status: 'cancelled',
          buyerEmail: 'jane.doe@unc.edu',
          createdAt: '2027-01-12T15:00:00Z',
        },
        { termStartDate: '2027-01-01' },
      ),
    ).toBeNull();

    expect(
      normalizeDueFlowStoreOrder(
        {
          id: 'ord_pre_term',
          status: 'completed',
          buyerEmail: 'jane.doe@unc.edu',
          createdAt: '2026-12-15T02:00:00Z',
        },
        { termStartDate: '2027-01-01' },
      ),
    ).toBeNull();
  });
});

describe('reconcileDueFlowPayments & reconcileDueFlowAll', () => {
  it('resolves memberId, matches unc_email then payment_emails, skips pre-term & non-paid, and parks unmatched', () => {
    const memberEmailsById = buildDueFlowMemberEmailMap([
      { id: 'df_jane', email: 'jane.doe@unc.edu' },
      { id: 'df_parent', email: 'PARENT.HEEL@gmail.com' },
      { id: 'df_stray', email: 'unknown.payer@gmail.com' },
    ]);

    const result = reconcileDueFlowPayments(
      [
        {
          id: 'pay_1',
          memberId: 'df_jane',
          status: 'paid',
          amount: '75.00',
          paidAt: '2027-01-10T12:00:00Z',
          description: 'Annual Club Dues',
        },
        {
          id: 'pay_2',
          memberId: 'df_parent',
          status: 'paid',
          amount: '45.00',
          paidAt: '2027-01-11T12:00:00Z',
          description: 'Spring Semester Dues',
        },
        {
          id: 'pay_3',
          memberId: 'df_stray',
          status: 'paid',
          amount: '45.00',
          paidAt: '2027-01-12T12:00:00Z',
        },
        {
          id: 'pay_old',
          memberId: 'df_jane',
          status: 'paid',
          amount: '45.00',
          paidAt: '2026-12-10T12:00:00Z',
          description: 'Old test payment',
        },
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
    expect(result.unmatched).toHaveLength(1);
  });

  it('reconciles store orders and merges both /v1/payments and /v1/store/orders counts', () => {
    const memberEmailsById = buildDueFlowMemberEmailMap([
      { id: 'df_jane', email: 'jane.doe@unc.edu' },
    ]);

    const storeOnly = reconcileDueFlowStoreOrders(
      [
        {
          id: 'ord_apple_pay',
          status: 'completed',
          amount: '45.00',
          createdAt: '2027-01-15T12:00:00Z',
          buyerEmail: 'random.gmail@gmail.com',
          customFields: { 'Student Email': 'Jane.Doe@ad.unc.edu' },
        },
        {
          id: 'ord_parent_email',
          status: 'paid',
          amount: '45.00',
          paidAt: '2027-01-16T12:00:00Z',
          buyerEmail: 'parent.heel@gmail.com',
        },
      ],
      MEMBERS,
      { memberEmailsById, termStartDate: '2027-01-01' },
    );

    expect(storeOnly.matched).toHaveLength(2);
    expect(storeOnly.matched[0].unc_email).toBe('jane.doe@unc.edu');
    expect(storeOnly.matched[1]).toMatchObject({
      unc_email: 'sam.heel@unc.edu',
      matched_via: 'payment_emails',
    });

    const merged = reconcileDueFlowAll(
      [
        {
          id: 'pay_direct',
          memberId: 'df_jane',
          status: 'paid',
          amount: '45.00',
          paidAt: '2027-01-10T12:00:00Z',
        },
        {
          id: 'pay_pre',
          memberId: 'df_jane',
          status: 'paid',
          amount: '45.00',
          paidAt: '2026-12-01T12:00:00Z',
        },
      ],
      [
        {
          id: 'ord_matched',
          status: 'paid',
          amount: '45.00',
          createdAt: '2027-01-11T12:00:00Z',
          buyerEmail: 'parent.heel@gmail.com',
        },
        {
          id: 'ord_unmatched',
          status: 'completed',
          amount: '45.00',
          createdAt: '2027-01-12T12:00:00Z',
          buyerEmail: 'new.person@gmail.com',
        },
        {
          id: 'ord_refunded',
          status: 'refunded',
          amount: '45.00',
          createdAt: '2027-01-12T12:00:00Z',
          buyerEmail: 'jane.doe@unc.edu',
        },
      ],
      MEMBERS,
      { memberEmailsById, termStartDate: '2027-01-01' },
    );

    expect(merged.processed).toBe(5);
    expect(merged.matched).toHaveLength(2);
    expect(merged.unmatched).toHaveLength(1);
    expect(merged.unmatched[0].dueflow_payment_id).toBe('ord_unmatched');
    expect(merged.skipped).toBe(2);
  });
});

describe('competition store order reconciliation', () => {
  it('matches competition orders by listingId or name, upgrades unpaid -> paid, and never marks semester dues paid', () => {
    const activeCompetitions = [
      {
        id: 'comp_1',
        name: 'Carolina Classic',
        dueflow_listing_id: 'lst_carolina_2027',
      },
      {
        id: 'comp_2',
        name: 'NAIGC Nationals',
        dueflow_listing_id: null,
      },
    ];

    const competitionMembers = [
      {
        competition_id: 'comp_1',
        unc_email: 'jane.doe@unc.edu',
        payment_status: 'unpaid' as const,
      },
      {
        competition_id: 'comp_1',
        unc_email: 'sam.heel@unc.edu',
        payment_status: 'waived' as const,
      },
      {
        competition_id: 'comp_2',
        unc_email: 'sam.heel@unc.edu',
        payment_status: 'unpaid' as const,
      },
    ];

    const result = reconcileDueFlowAll(
      [],
      [
        // 1. Matches comp_1 via listingId and @unc.edu custom field; upgrades unpaid -> paid
        {
          id: 'ord_comp_1',
          status: 'completed',
          amount: '35.00',
          createdAt: '2027-02-01T12:00:00Z',
          buyerEmail: 'apple.pay@icloud.com',
          items: [
            {
              listingId: 'lst_carolina_2027',
              name: 'Meet Travel Fee',
              customFields: [{ label: 'UNC Email', value: 'Jane.Doe@unc.edu' }],
            },
          ],
        },
        // 2. Matches comp_1 for waived athlete (sam.heel via parent.heel@gmail.com); must NOT overwrite waived
        {
          id: 'ord_comp_waived',
          status: 'paid',
          listingId: 'lst_carolina_2027',
          amount: '35.00',
          paidAt: '2027-02-02T12:00:00Z',
          buyerEmail: 'parent.heel@gmail.com',
        },
        // 3. Matches comp_2 via line item name fallback
        {
          id: 'ord_comp_2',
          status: 'paid',
          amount: '120.00',
          paidAt: '2027-02-03T12:00:00Z',
          buyerEmail: 'parent.heel@gmail.com',
          items: [{ name: '2027 NAIGC Nationals Travel Fee' }],
        },
        // 4. Unpaid/pending competition order must NEVER downgrade paid/waived
        {
          id: 'ord_comp_pending',
          status: 'pending',
          listingId: 'lst_carolina_2027',
          amount: '35.00',
          createdAt: '2027-02-04T12:00:00Z',
          buyerEmail: 'jane.doe@unc.edu',
        },
      ],
      MEMBERS,
      {
        termStartDate: '2027-01-01',
        activeCompetitions,
        competitionMembers,
      },
    );

    // Critical guardrail: zero cross-contamination into semester dues (`matched` or `unmatched`)
    expect(result.matched).toEqual([]);
    expect(result.unmatched).toEqual([]);

    expect(result.processed).toBe(4);
    expect(result.competitionMatched).toBe(3);
    expect(result.skipped).toBe(1);
    expect(result.competitionUpdates).toEqual([
      {
        competition_id: 'comp_1',
        unc_email: 'jane.doe@unc.edu',
        payment_status: 'paid',
        amount_paid: 35,
      },
      {
        competition_id: 'comp_2',
        unc_email: 'sam.heel@unc.edu',
        payment_status: 'paid',
        amount_paid: 120,
      },
    ]);
  });
});

describe('UNC subdomain email normalization', () => {
  it('normalizes @email.unc.edu, @ad.unc.edu, and @live.unc.edu across members, custom fields, buyerEmail, and competition matching', () => {
    const memberEmailsById = buildDueFlowMemberEmailMap([
      { id: 'mem_email', email: 'Jane.Doe@email.unc.edu' },
      { id: 'mem_ad', email: 'Sam.Heel@ad.unc.edu' },
    ]);

    expect(memberEmailsById.get('mem_email')).toBe('jane.doe@unc.edu');
    expect(memberEmailsById.get('mem_ad')).toBe('sam.heel@unc.edu');

    const normalizedOrder = normalizeDueFlowStoreOrder(
      {
        id: 'ord_alias_custom',
        status: 'paid',
        amount: '45.00',
        createdAt: '2027-01-20T12:00:00Z',
        buyerEmail: 'Jane.Doe@ad.unc.edu',
        customFields: [{ label: 'UNC Email', value: 'Sam.Heel@email.unc.edu' }],
      },
      { memberEmailsById },
    );

    expect(normalizedOrder).toMatchObject({
      payer_email: 'sam.heel@unc.edu',
      unc_email_input: 'sam.heel@unc.edu',
      candidate_emails: ['sam.heel@unc.edu', 'jane.doe@unc.edu'],
    });

    const reconciled = reconcileDueFlowAll(
      [
        {
          id: 'pay_email_alias',
          memberId: 'mem_email',
          status: 'paid',
          amount: '45.00',
          paidAt: '2027-01-21T12:00:00Z',
        },
      ],
      [
        {
          id: 'ord_ad_buyer',
          status: 'completed',
          amount: '45.00',
          createdAt: '2027-01-22T12:00:00Z',
          buyerEmail: 'Sam.Heel@ad.unc.edu',
        },
        {
          id: 'ord_comp_email_alias',
          status: 'paid',
          listingId: 'lst_meet_alias',
          amount: '35.00',
          paidAt: '2027-01-23T12:00:00Z',
          buyerEmail: 'applepay@icloud.com',
          customFields: [
            { label: 'Student Email', value: 'Jane.Doe@email.unc.edu' },
          ],
        },
      ],
      MEMBERS,
      {
        memberEmailsById,
        termStartDate: '2027-01-01',
        activeCompetitions: [
          {
            id: 'comp_alias',
            name: 'Tar Heel Invitational',
            dueflow_listing_id: 'lst_meet_alias',
          },
        ],
        competitionMembers: [
          {
            competition_id: 'comp_alias',
            unc_email: 'jane.doe@unc.edu',
            payment_status: 'unpaid',
          },
        ],
      },
    );

    expect(reconciled.matched.map((m) => m.unc_email)).toEqual([
      'jane.doe@unc.edu',
      'sam.heel@unc.edu',
    ]);
    expect(reconciled.unmatched).toEqual([]);
    expect(reconciled.competitionUpdates).toEqual([
      {
        competition_id: 'comp_alias',
        unc_email: 'jane.doe@unc.edu',
        payment_status: 'paid',
        amount_paid: 35,
      },
    ]);
  });
});
