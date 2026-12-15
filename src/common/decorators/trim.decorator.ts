import { Transform } from 'class-transformer';

/** Trims strings and leaves any other type alone, so validators (not a TypeError) reject bad input. */
export const Trim = () =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));
