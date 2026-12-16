import { describe, expect, it } from 'vitest';
import type { DuesPlan } from '../types/database';
import {
  resolvePublicCheckoutButtons,
  validatePublicCheckInEmail,
} from './publicSettings';

const FALLBACK_URL = 'https://dueflow.co/default';

function makePlan(overrides: Partial<DuesPlan> = {}): DuesPlan {
  return {
    id: 'plan-1',
    term_id: '2027-SPRING',
    name: 'Semester Dues',
    coverage: 'semester',
    base_checkout_url: 'https://dueflow.co/semester',
    is_active: true,
    sort_order: 0,
    ...overrides,
  };
}

describe('resolvePublicCheckoutButtons', () => {
  it('falls back to default DueFlow URL when no active plans exist', () => {
    expect(resolvePublicCheckoutButtons([], FALLBACK_URL)).toEqual([
      { key: 'default', label: 'Pay Dues', url: FALLBACK_URL },
    ]);
  });

  it('collapses to a single Pay Dues button when all active plans share the same URL', () => {
    const buttons = resolvePublicCheckoutButtons(
      [
        makePlan({
          id: 'p1',
          name: 'Semester Dues',
          base_checkout_url: 'https://dueflow.co/shared',
        }),
        makePlan({
          id: 'p2',
          name: 'Annual Dues',
          coverage: 'annual',
          base_checkout_url: ' https://dueflow.co/shared ',
        }),
      ],
      FALLBACK_URL,
    );

    expect(buttons).toEqual([
      { key: 'p1', label: 'Pay Dues', url: 'https://dueflow.co/shared' },
    ]);
  });

  it('renders separate labeled buttons when active plans have distinct URLs', () => {
    const buttons = resolvePublicCheckoutButtons(
      [
        makePlan({
          id: 'p1',
          name: 'Semester Dues',
          base_checkout_url: 'https://dueflow.co/semester',
        }),
        makePlan({
          id: 'p2',
          name: 'Annual Dues',
          coverage: 'annual',
          base_checkout_url: 'https://dueflow.co/annual',
        }),
      ],
      FALLBACK_URL,
    );

    expect(buttons).toEqual([
      {
        key: 'p1',
        label: 'Pay Dues — Semester Dues',
        url: 'https://dueflow.co/semester',
      },
      {
        key: 'p2',
        label: 'Pay Dues — Annual Dues',
        url: 'https://dueflow.co/annual',
      },
    ]);
  });
});

describe('formatOrderDeadline', () => {
  it('formats YYYY-MM-DD dates in UTC as "Order by Mon D"', async () => {
    const { formatOrderDeadline } = await import('./publicSettings');
    expect(formatOrderDeadline('2027-02-15')).toBe('Order by Feb 15');
    expect(formatOrderDeadline(null)).toBeNull();
    expect(formatOrderDeadline('')).toBeNull();
  });
});

describe('validatePublicCheckInEmail', () => {
  it('normalizes @email.unc.edu, @ad.unc.edu, and @live.unc.edu aliases to @unc.edu', () => {
    expect(validatePublicCheckInEmail('  Jane.Doe@UNC.EDU ')).toBe(
      'jane.doe@unc.edu',
    );
    expect(validatePublicCheckInEmail('Jane.Doe@email.unc.edu')).toBe(
      'jane.doe@unc.edu',
    );
    expect(validatePublicCheckInEmail('alex@AD.UNC.EDU')).toBe('alex@unc.edu');
    expect(validatePublicCheckInEmail('sam.heel@live.unc.edu')).toBe(
      'sam.heel@unc.edu',
    );
  });

  it('rejects blank, invalid, or non-UNC email inputs', () => {
    expect(() => validatePublicCheckInEmail('   ')).toThrow(
      'Enter your @unc.edu email address.',
    );
    expect(() => validatePublicCheckInEmail('student@gmail.com')).toThrow(
      'Please enter a valid @unc.edu email address.',
    );
    expect(() => validatePublicCheckInEmail('not-an-email')).toThrow(
      'Please enter a valid @unc.edu email address.',
    );
  });
});
