import { Transform } from 'class-transformer';

/** Trims strings and leaves any other type alone, so validators (not a TypeError) reject bad input. */
export const Trim = () =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));

/** Trims and lowercases strings (for emails). Same rule: non-strings pass through to the validators. */
export const NormalizeEmail = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value
  );
