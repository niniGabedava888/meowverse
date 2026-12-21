import { BadRequestException } from '@nestjs/common';

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Turns `YYYY-MM-DD` into a Date at UTC midnight, or throws.
 * `new Date('2026-02-31')` silently becomes March 3rd, so we convert back and compare.
 */
export function parseDay(value: string, field: string): Date {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${field} is not a real calendar date`);
  }
  return date;
}

/** Midnight (UTC) at the start of today. */
export function startOfTodayUtc(now: number = Date.now()): Date {
  return new Date(Math.floor(now / DAY_MS) * DAY_MS);
}
