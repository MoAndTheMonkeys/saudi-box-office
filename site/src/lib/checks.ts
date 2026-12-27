// The checks of review.json, and those a decision accepted, as the marks show them. Pure, so tests/decided.test.ts can
// give it checks the real data does not hold.

/** An open check as review.json lists it: the report, the value it is recorded on ("entries/3/week_revenue") and its rule. */
export type Open = { report: string; path: string; kind: string };
/** One open check on one value it doubts. `of` is the value the check is recorded on: the two halves of one check share it. */
export type OnValue = Open & { of: string };

/** A ticket price is a revenue over its tickets, so a check on it doubts both. The reconciler records it on the revenue
 *  (pipeline/sbo/prices.py). */
const HALVES: Record<string, string[]> = { price_week: ["week_revenue", "week_tickets"], price_total: ["cum_revenue", "cum_tickets"] };

/** Every check, once on each value it doubts: the value it is recorded on and, for a ticket price, the other half of the row. */
export const spread = (open: Open[]): OnValue[] => open.flatMap((o) => {
  const row = /^(entries\/\d+)\/\w+$/.exec(o.path)?.[1], halves = row && HALVES[o.kind];
  return (halves ? halves.map((f) => `${row}/${f}`) : [o.path]).map((path) => ({ ...o, path, of: o.path }));
});
