/**
 * Money is stored in whole cents (integers) so sums and fees are exact.
 * The API speaks dollars; convert only at the edges with these helpers.
 */

/** Dollars from a request (e.g. 49.99) -> integer cents (4999). */
export const toCents = (dollars: number): number => Math.round(dollars * 100);

/** Integer cents from the database -> dollars for a response. */
export const fromCents = (cents: number): number => cents / 100;
