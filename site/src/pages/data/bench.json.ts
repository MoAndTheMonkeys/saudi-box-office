// What the Compare page loads: every run in the reports shown, and the market it ran in. Small on purpose, for a phone:
// the full, documented dataset is /data/sbo.json. client/compare/run.ts reads it.
import { packed } from "../../lib/bench";

export function GET() {
  // a value left undefined at the end of a list is written as null: such a list is cut
  const text = JSON.stringify(packed, (_, value: unknown) => (Array.isArray(value) && value.at(-1) === undefined ? value.slice(0, -1) : value));
  return new Response(text, { headers: { "Content-Type": "application/json; charset=utf-8" } });
}
