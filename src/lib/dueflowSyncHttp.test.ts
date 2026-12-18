import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DUEFLOW_MEMBERS_URL,
  DUEFLOW_PAYMENTS_URL,
  DUEFLOW_STORE_ORDERS_URL,
  fetchPaginatedDueFlowEndpoint,
  runDueFlowSync,
  type DueFlowSyncState,
  type DueFlowSyncStore,
  type TermMembershipUpsertRow,
} from './dueflowSync';

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeFakeStore(state: DueFlowSyncState) {
  const upsertedTerms: TermMembershipUpsertRow[] = [];
  const upsertedUnmatched: unknown[] = [];
  const upgradedCompetitions: unknown[] = [];
  const syncedTimestamps: string[] = [];

  const store: DueFlowSyncStore = {
    loadSyncState: vi.fn(async () => state),
    upsertTermMemberships: vi.fn(async (rows) => {
      upsertedTerms.push(...rows);
    }),
    upsertUnmatchedPayments: vi.fn(async (rows) => {
      upsertedUnmatched.push(...rows);
    }),
    upgradeCompetitionMembers: vi.fn(async (updates) => {
      upgradedCompetitions.push(...updates);
    }),
    markDueFlowSyncCompleted: vi.fn(async (syncedAtIso) => {
      syncedTimestamps.push(syncedAtIso);
    }),
  };

  return {
    store,
    upsertedTerms,
    upsertedUnmatched,
    upgradedCompetitions,
    syncedTimestamps,
  };
}

const BASE_STATE: DueFlowSyncState = {
  activeTermId: '2027-SPRING',
  terms: [
    { id: '2027-SPRING', start_date: '2027-01-01' },
    { id: '2026-FALL', start_date: '2026-08-15' },
  ],
  members: [
    { unc_email: 'jane.doe@unc.edu', payment_emails: [] },
    { unc_email: 'sam.heel@unc.edu', payment_emails: ['parent.heel@gmail.com'] },
    { unc_email: 'alex.ram@unc.edu', payment_emails: [] },
  ],
  activeCompetitions: [
    {
      id: 'comp_carolina',
      term_id: '2027-SPRING',
      name: 'Carolina Classic',
      dueflow_listing_id: 'lst_meet_carolina',
    },
  ],
  competitionMembers: [
    {
      competition_id: 'comp_carolina',
      unc_email: 'alex.ram@unc.edu',
      payment_status: 'unpaid',
    },
  ],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DueFlow HTTP client (spy & cursor pagination)', () => {
  it('calls /v1/payments, /v1/store/orders, and /v1/members with GET and Bearer header via globalThis.fetch spy', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        jsonResponse({ data: [], hasMore: false, nextCursor: null }),
      );

    const { store } = makeFakeStore(BASE_STATE);
    await runDueFlowSync(store, 'df_secret_token_123');

    expect(fetchSpy).toHaveBeenCalledTimes(3);

    const calls = fetchSpy.mock.calls.map(([url, init]) => ({
      url: String(url),
      method: init?.method,
      headers: init?.headers as Record<string, string>,
    }));

    expect(calls).toEqual(
      expect.arrayContaining([
        {
          url: DUEFLOW_PAYMENTS_URL,
          method: 'GET',
          headers: {
            Authorization: 'Bearer df_secret_token_123',
            Accept: 'application/json',
          },
        },
        {
          url: DUEFLOW_STORE_ORDERS_URL,
          method: 'GET',
          headers: {
            Authorization: 'Bearer df_secret_token_123',
            Accept: 'application/json',
          },
        },
        {
          url: DUEFLOW_MEMBERS_URL,
          method: 'GET',
          headers: {
            Authorization: 'Bearer df_secret_token_123',
            Accept: 'application/json',
          },
        },
      ]),
    );
  });

  it('paginates with ?cursor=<nextCursor> while hasMore is true and merges all pages', async () => {
    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const cursor = url.searchParams.get('cursor');

      if (url.pathname === '/v1/payments') {
        if (!cursor) {
          return jsonResponse({
            data: [{ id: 'pay_p1' }],
            hasMore: true,
            nextCursor: 'pay_cursor_2',
          });
        }
        if (cursor === 'pay_cursor_2') {
          return jsonResponse({
            data: [{ id: 'pay_p2' }],
            hasMore: false,
            nextCursor: null,
          });
        }
      }

      if (url.pathname === '/v1/store/orders') {
        if (!cursor) {
          return jsonResponse({
            data: [{ id: 'ord_p1' }],
            hasMore: true,
            nextCursor: 'ord_cursor_2',
          });
        }
        if (cursor === 'ord_cursor_2') {
          return jsonResponse({
            data: [{ id: 'ord_p2' }],
            hasMore: false,
          });
        }
      }

      return jsonResponse({ data: [], hasMore: false, nextCursor: null });
    });

    const payments = await fetchPaginatedDueFlowEndpoint(
      DUEFLOW_PAYMENTS_URL,
      'tok_test',
      fetchStub,
    );
    const orders = await fetchPaginatedDueFlowEndpoint(
      DUEFLOW_STORE_ORDERS_URL,
      'tok_test',
      fetchStub,
    );

    expect(payments).toEqual([{ id: 'pay_p1' }, { id: 'pay_p2' }]);
    expect(orders).toEqual([{ id: 'ord_p1' }, { id: 'ord_p2' }]);
    expect(fetchStub).toHaveBeenNthCalledWith(
      2,
      'https://api.dueflow.co/v1/payments?cursor=pay_cursor_2',
      expect.objectContaining({ method: 'GET' }),
    );
    expect(fetchStub).toHaveBeenNthCalledWith(
      4,
      'https://api.dueflow.co/v1/store/orders?cursor=ord_cursor_2',
      expect.objectContaining({ method: 'GET' }),
    );
  });
});

describe('DueFlow HTTP error handling', () => {
  it.each([
    {
      status: 401,
      body: 'Invalid Bearer token',
      path: '/v1/payments',
    },
    {
      status: 403,
      body: 'Missing required scope: store:read',
      path: '/v1/store/orders',
    },
    {
      status: 429,
      body: 'Rate limit exceeded',
      path: '/v1/members',
    },
    {
      status: 500,
      body: 'Internal Server Error',
      path: '/v1/store/orders',
    },
  ])(
    'throws descriptive error on HTTP $status without writing partial DB changes',
    async ({ status, body, path }) => {
      const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (url.pathname === path) {
          return new Response(body, { status });
        }
        return jsonResponse({
          data: [
            {
              id: 'pay_should_not_commit',
              status: 'paid',
              amount: '45.00',
              paidAt: '2027-01-15T12:00:00Z',
              payer_email: 'jane.doe@unc.edu',
            },
          ],
          hasMore: false,
          nextCursor: null,
        });
      });

      const { store } = makeFakeStore(BASE_STATE);

      await expect(
        runDueFlowSync(store, 'tok_test', fetchStub),
      ).rejects.toThrow(`DueFlow API error (${status} ${path}): ${body}`);

      expect(store.upsertTermMemberships).not.toHaveBeenCalled();
      expect(store.upsertUnmatchedPayments).not.toHaveBeenCalled();
      expect(store.upgradeCompetitionMembers).not.toHaveBeenCalled();
      expect(store.markDueFlowSyncCompleted).not.toHaveBeenCalled();
    },
  );
});

describe('Full DueFlow sync dry-run (end-to-end with fake DB)', () => {
  it('reconciles paginated payments + store orders and isolates competition orders from semester dues', async () => {
    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const cursor = url.searchParams.get('cursor');

      if (url.pathname === '/v1/members') {
        return jsonResponse({
          data: [
            { id: 'df_sam', email: 'parent.heel@gmail.com' },
            { id: 'df_alex', email: 'alex.ram@unc.edu' },
          ],
          hasMore: false,
          nextCursor: null,
        });
      }

      if (url.pathname === '/v1/payments') {
        if (!cursor) {
          return jsonResponse({
            data: [
              // 1. Direct member payment resolved via memberId -> parent.heel@gmail.com -> sam.heel@unc.edu
              {
                id: 'pay_direct_sam',
                memberId: 'df_sam',
                status: 'paid',
                amount: '45.00',
                paidAt: '2027-01-12T14:00:00Z',
                description: 'Spring Semester Dues',
              },
            ],
            hasMore: true,
            nextCursor: 'pay_page_2',
          });
        }
        return jsonResponse({
          data: [
            // 2. Refunded direct payment -> skipped
            {
              id: 'pay_refunded',
              memberId: 'df_alex',
              status: 'refunded',
              amount: '45.00',
              paidAt: '2027-01-13T14:00:00Z',
            },
          ],
          hasMore: false,
          nextCursor: null,
        });
      }

      if (url.pathname === '/v1/store/orders') {
        if (!cursor) {
          return jsonResponse({
            data: [
              // 3. Guest store order with Apple Pay buyerEmail + custom @unc.edu field -> jane.doe@unc.edu
              {
                id: 'ord_guest_jane',
                status: 'completed',
                totalAmount: '45.00',
                createdAt: '2027-01-14T16:00:00Z',
                buyerEmail: 'jane.applepay@icloud.com',
                items: [
                  {
                    name: 'Spring 2027 Semester Dues',
                    customFields: [
                      { label: 'UNC Email', value: '  Jane.Doe@UNC.EDU ' },
                    ],
                  },
                ],
              },
              // 4. Competition meet order for Alex (must update competition_members ONLY, NOT semester dues!)
              {
                id: 'ord_meet_alex',
                status: 'paid',
                totalAmount: '35.00',
                paidAt: '2027-02-01T10:00:00Z',
                memberId: 'df_alex',
                items: [
                  {
                    listingId: 'lst_meet_carolina',
                    name: 'Carolina Classic Meet Fee',
                  },
                ],
              },
            ],
            hasMore: true,
            nextCursor: 'ord_page_2',
          });
        }

        return jsonResponse({
          data: [
            // 5. Stray unmatched store order -> parked in unmatched_payments
            {
              id: 'ord_unmatched',
              status: 'completed',
              totalAmount: '45.00',
              createdAt: '2027-01-18T10:00:00Z',
              buyerEmail: 'stray.buyer@gmail.com',
              items: [{ name: 'Spring Semester Dues' }],
            },
            // 6. Pending store order -> skipped
            {
              id: 'ord_pending',
              status: 'pending',
              totalAmount: '45.00',
              createdAt: '2027-01-19T10:00:00Z',
              buyerEmail: 'alex.ram@unc.edu',
            },
          ],
          hasMore: false,
          nextCursor: null,
        });
      }

      return jsonResponse({}, 404);
    });

    const {
      store,
      upsertedTerms,
      upsertedUnmatched,
      upgradedCompetitions,
      syncedTimestamps,
    } = makeFakeStore(BASE_STATE);

    const summary = await runDueFlowSync(store, 'tok_live_test', fetchStub);

    expect(summary).toEqual({
      processed: 6,
      matched: 3, // 2 semester dues (sam + jane) + 1 competition meet (alex)
      unmatched: 1,
      competitionMatched: 1,
      skipped: 2, // 1 refunded payment + 1 pending order
    });

    // Only Sam and Jane should be marked paid for semester dues; Alex must NOT be marked paid!
    expect(upsertedTerms).toEqual([
      {
        unc_email: 'sam.heel@unc.edu',
        term_id: '2027-SPRING',
        dues_status: 'paid',
        dues_source: 'dueflow',
        plan_type: 'semester',
        amount_paid: 45,
      },
      {
        unc_email: 'jane.doe@unc.edu',
        term_id: '2027-SPRING',
        dues_status: 'paid',
        dues_source: 'dueflow',
        plan_type: 'semester',
        amount_paid: 45,
      },
    ]);

    expect(syncedTimestamps).toHaveLength(1);
    expect(Number.isNaN(Date.parse(syncedTimestamps[0]))).toBe(false);

    expect(upsertedUnmatched).toEqual([
      {
        dueflow_payment_id: 'ord_unmatched',
        payer_email: 'stray.buyer@gmail.com',
        amount_paid: 45,
        plan_type: 'semester',
        paid_at: '2027-01-18T10:00:00.000Z',
      },
    ]);

    expect(upgradedCompetitions).toEqual([
      {
        competition_id: 'comp_carolina',
        unc_email: 'alex.ram@unc.edu',
        payment_status: 'paid',
        amount_paid: 35,
      },
    ]);
  });

  it('preserves existing dues_source on already-paid rows while setting dues_source = dueflow for unpaid upgrades', async () => {
    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/v1/payments') {
        return jsonResponse({
          data: [
            {
              id: 'pay_exec_already_paid',
              status: 'paid',
              amount: '45.00',
              paidAt: '2027-01-15T12:00:00Z',
              payer_email: 'jane.doe@unc.edu',
              description: 'Semester Dues',
            },
            {
              id: 'pay_unpaid_upgrade',
              status: 'paid',
              amount: '45.00',
              paidAt: '2027-01-16T12:00:00Z',
              payer_email: 'sam.heel@unc.edu',
              description: 'Semester Dues',
            },
          ],
          hasMore: false,
          nextCursor: null,
        });
      }
      return jsonResponse({ data: [], hasMore: false, nextCursor: null });
    });

    const { store, upsertedTerms, syncedTimestamps } = makeFakeStore({
      ...BASE_STATE,
      termMemberships: [
        {
          unc_email: 'jane.doe@unc.edu',
          term_id: '2027-SPRING',
          dues_status: 'paid',
          dues_source: 'exec',
        },
        {
          unc_email: 'sam.heel@unc.edu',
          term_id: '2027-SPRING',
          dues_status: 'unpaid',
          dues_source: null,
        },
      ],
    });

    await runDueFlowSync(store, 'tok_live_test', fetchStub);

    expect(upsertedTerms).toEqual([
      {
        unc_email: 'jane.doe@unc.edu',
        term_id: '2027-SPRING',
        dues_status: 'paid',
        dues_source: 'exec',
        plan_type: 'semester',
        amount_paid: 45,
      },
      {
        unc_email: 'sam.heel@unc.edu',
        term_id: '2027-SPRING',
        dues_status: 'paid',
        dues_source: 'dueflow',
        plan_type: 'semester',
        amount_paid: 45,
      },
    ]);
    expect(syncedTimestamps).toHaveLength(1);
  });
});
