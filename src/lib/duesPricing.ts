import type { DuesPlan } from '../types/database';

export type PricingPlanInput = Pick<
  DuesPlan,
  | 'base_amount'
  | 'late_amount'
  | 'increase_after_weeks'
  | 'increase_date_override'
  | 'base_checkout_url'
  | 'late_checkout_url'
>;

export interface ResolvedPlanPrice {
  currentAmount: number;
  currentCheckoutUrl: string;
  isLatePrice: boolean;
  nextIncreaseDate: Date | null;
  nextAmount: number | null;
}

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseUtcDate(value: string | null | undefined): Date | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const match = DATE_ONLY_REGEX.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const utcDate = new Date(Date.UTC(year, month - 1, day));
    if (
      utcDate.getUTCFullYear() === year &&
      utcDate.getUTCMonth() === month - 1 &&
      utcDate.getUTCDate() === day
    ) {
      return utcDate;
    }
    return null;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function addDaysUtc(date: Date, days: number): Date {
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + days,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  );
}

/**
 * Resolves the active price and DueFlow checkout URL for a dues plan based on
 * either `increase_date_override` or `termStartDate + increase_after_weeks * 7 days`.
 */
export function resolveActivePlanPrice(
  plan: PricingPlanInput,
  termStartDate: string | null | undefined,
  now: Date = new Date(),
): ResolvedPlanPrice {
  const baseUrl = plan.base_checkout_url.trim();
  const lateUrl = plan.late_checkout_url?.trim() ?? '';

  if (
    plan.late_amount === null ||
    plan.late_amount === undefined ||
    !Number.isFinite(plan.late_amount)
  ) {
    return {
      currentAmount: plan.base_amount,
      currentCheckoutUrl: baseUrl,
      isLatePrice: false,
      nextIncreaseDate: null,
      nextAmount: null,
    };
  }

  let effectiveIncreaseDate: Date | null = parseUtcDate(
    plan.increase_date_override,
  );

  if (
    !effectiveIncreaseDate &&
    plan.increase_after_weeks !== null &&
    plan.increase_after_weeks !== undefined &&
    Number.isFinite(plan.increase_after_weeks)
  ) {
    const startDate = parseUtcDate(termStartDate);
    if (startDate) {
      effectiveIncreaseDate = addDaysUtc(
        startDate,
        plan.increase_after_weeks * 7,
      );
    }
  }

  if (!effectiveIncreaseDate) {
    return {
      currentAmount: plan.base_amount,
      currentCheckoutUrl: baseUrl,
      isLatePrice: false,
      nextIncreaseDate: null,
      nextAmount: null,
    };
  }

  if (now.getTime() >= effectiveIncreaseDate.getTime()) {
    return {
      currentAmount: plan.late_amount,
      currentCheckoutUrl: lateUrl || baseUrl,
      isLatePrice: true,
      nextIncreaseDate: null,
      nextAmount: null,
    };
  }

  return {
    currentAmount: plan.base_amount,
    currentCheckoutUrl: baseUrl,
    isLatePrice: false,
    nextIncreaseDate: effectiveIncreaseDate,
    nextAmount: plan.late_amount,
  };
}

export function formatDuesAmount(amount: number): string {
  if (Number.isInteger(amount)) {
    return `$${amount}`;
  }
  return `$${amount.toFixed(2)}`;
}

export function formatIncreaseDate(date: Date, includeYear = true): string {
  return date.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
}
