import { describe, expect, it } from 'vitest';
import {
  formatDuesAmount,
  formatIncreaseDate,
  resolveActivePlanPrice,
  type PricingPlanInput,
} from './duesPricing';

const SEMESTER_PLAN: PricingPlanInput = {
  base_amount: 45,
  late_amount: 50,
  increase_after_weeks: 3,
  increase_date_override: null,
  base_checkout_url: 'https://dueflow.co/semester-early',
  late_checkout_url: 'https://dueflow.co/semester-late',
};

describe('resolveActivePlanPrice', () => {
  it('uses base price and URL before the scheduled increase date', () => {
    const resolved = resolveActivePlanPrice(
      SEMESTER_PLAN,
      '2027-01-01',
      new Date('2027-01-21T23:59:59Z'),
    );

    expect(resolved.isLatePrice).toBe(false);
    expect(resolved.currentAmount).toBe(45);
    expect(resolved.currentCheckoutUrl).toBe('https://dueflow.co/semester-early');
    expect(resolved.nextAmount).toBe(50);
    expect(resolved.nextIncreaseDate?.toISOString()).toBe(
      '2027-01-22T00:00:00.000Z',
    );
    expect(formatIncreaseDate(resolved.nextIncreaseDate!)).toBe('Jan 22, 2027');
    expect(formatIncreaseDate(resolved.nextIncreaseDate!, false)).toBe('Jan 22');
  });

  it('switches to late price and late checkout URL on or after the increase date', () => {
    const onDate = resolveActivePlanPrice(
      SEMESTER_PLAN,
      '2027-01-01',
      new Date('2027-01-22T00:00:00Z'),
    );

    expect(onDate).toEqual({
      currentAmount: 50,
      currentCheckoutUrl: 'https://dueflow.co/semester-late',
      isLatePrice: true,
      nextIncreaseDate: null,
      nextAmount: null,
    });

    const afterDate = resolveActivePlanPrice(
      { ...SEMESTER_PLAN, late_checkout_url: '   ' },
      '2027-01-01',
      new Date('2027-02-05T12:00:00Z'),
    );

    expect(afterDate.isLatePrice).toBe(true);
    expect(afterDate.currentAmount).toBe(50);
    // Falls back to base_checkout_url when late_checkout_url is blank
    expect(afterDate.currentCheckoutUrl).toBe(
      'https://dueflow.co/semester-early',
    );
  });

  it('honors manual increase_date_override over increase_after_weeks', () => {
    const planWithOverride: PricingPlanInput = {
      ...SEMESTER_PLAN,
      increase_after_weeks: 3,
      increase_date_override: '2027-01-15',
    };

    const beforeOverride = resolveActivePlanPrice(
      planWithOverride,
      '2027-01-01',
      new Date('2027-01-14T18:00:00Z'),
    );
    expect(beforeOverride.isLatePrice).toBe(false);
    expect(beforeOverride.nextIncreaseDate?.toISOString()).toBe(
      '2027-01-15T00:00:00.000Z',
    );

    const onOverride = resolveActivePlanPrice(
      planWithOverride,
      '2027-01-01',
      new Date('2027-01-15T00:00:00Z'),
    );
    expect(onOverride.isLatePrice).toBe(true);
    expect(onOverride.currentAmount).toBe(50);
    expect(onOverride.currentCheckoutUrl).toBe(
      'https://dueflow.co/semester-late',
    );
  });

  it('keeps base price and returns null increase metadata when a plan has no late price', () => {
    const fixedPlan: PricingPlanInput = {
      base_amount: 80,
      late_amount: null,
      increase_after_weeks: 2,
      increase_date_override: null,
      base_checkout_url: 'https://dueflow.co/annual',
      late_checkout_url: null,
    };

    const resolved = resolveActivePlanPrice(
      fixedPlan,
      '2027-01-01',
      new Date('2027-03-01T00:00:00Z'),
    );

    expect(resolved).toEqual({
      currentAmount: 80,
      currentCheckoutUrl: 'https://dueflow.co/annual',
      isLatePrice: false,
      nextIncreaseDate: null,
      nextAmount: null,
    });
    expect(formatDuesAmount(45)).toBe('$45');
    expect(formatDuesAmount(45.5)).toBe('$45.50');
  });
});
