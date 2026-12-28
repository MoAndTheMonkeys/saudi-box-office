// Compare's key numbers: the shape of each run, which any two films can be compared by, and what each has reported so
// far, which names no leader while a film is still showing. Pure (tests/compare.test.ts).
import { change, num, pct, sar, type Bounds, type Change, type Fig, type Lang } from "../../lib/fmt.ts";
import { measures, type Measure, type Measures } from "../../lib/measures.ts";
import { floorChange, showing, type Bench, type Run } from "./run.ts";

type Key = {
  of: keyof Measures; name: [en: string, ar: string]; about?: [en: string, ar: string];
  text(r: Fig | Bounds, lang: Lang): string;
  change?: (now: Measure, before: Measure) => (Change & { floor?: boolean }) | null;
  /** The lowest leads (a rank). */
  lowest?: boolean;
  /** Neither end of its scale is better, so its change has no colour. */
  plain?: boolean;
  /** The reports are a span from first to last, or the figure runs through its one report. */
  dates?: "span" | "through";
};

const percent = ({ value }: Bounds, lang: Lang) => pct((value * 100).toFixed(value < 0.1 ? 1 : 0), lang);
const money = (f: Fig, lang: Lang) => sar(f.value, lang, f.precision);
const whole = ({ value }: Fig | Bounds) => String(Math.round(value));

export const SHAPE: Key[] = [
  { of: "opening", name: ["Opening week", "أسبوع الافتتاح"], about: ["week 1", "الأسبوع 1"], text: money, change },
  { of: "w2", name: ["First full week", "أول أسبوع كامل"], about: ["week 2", "الأسبوع 2"], text: money, change },
  { of: "hold", name: ["Hold", "الصمود"], about: ["week 3 ÷ week 2", "الأسبوع 3 ÷ الأسبوع 2"], text: percent, change },
  { of: "best", name: ["Best week", "أفضل أسبوع"], about: ["revenue", "الإيراد"], text: money, change },
  { of: "share", name: ["Peak share of the market", "أعلى حصة من السوق"], about: ["best week", "أفضل أسبوع"], text: percent, change },
  { of: "atp", name: ["SAR per ticket", "ريال للتذكرة"], text: whole, change, plain: true, dates: "span" },
  { of: "rank", name: ["Best rank", "أفضل مركز"], text: ({ value }, lang) => rank(value, lang), lowest: true },
];
export const SO_FAR: Key[] = [
  { of: "total", name: ["Total so far", "الإجمالي حتى الآن"], about: ["last reported totals", "آخر الإجماليات المنشورة"], text: money, dates: "through" },
  { of: "tickets", name: ["Tickets so far", "التذاكر حتى الآن"], about: ["last reported totals", "آخر الإجماليات المنشورة"], text: (f: Fig, lang) => num(f.value, lang, f.precision), dates: "through" },
  { of: "weeks", name: ["Weeks in the top 10", "أسابيع في أعلى 10"], text: whole, dates: "span",
    change: (now, before) => floorChange(now.value, !!now.floor, before.value, !!before.floor) },
];
/** What the report at the top shows, a panel each. The rest stands in the full table: the best week is week 1 or 2 in 24
 *  runs of 25, the best rank is #1 for most films anyone compares, and the totals stand beside the bars. */
const short = (f: Fig | Bounds, lang: Lang) => num(f.value, lang, (f as Fig).precision);
export const REPORT: { key: Key; unit: [en: string, ar: string]; text: Key["text"] }[] = [
  { of: "opening", unit: ["SAR", "ريال"] as const, text: short }, { of: "w2", unit: ["SAR", "ريال"] as const, text: short }, { of: "hold", unit: ["", ""] as const, text: percent },
  { of: "share", unit: ["", ""] as const, text: percent }, { of: "atp", unit: ["", ""] as const, text: whole }, { of: "weeks", unit: ["", ""] as const, text: whole },
].map(({ of, unit, text }) => ({ key: [...SHAPE, ...SO_FAR].find((key) => key.of === of)!, unit: [...unit], text }));
/** A "#3" keeps its sign on its left after an Arabic word. */
export const rank = (n: number, lang: Lang) => (lang === "ar" ? `\u2066#${n}\u2069` : `#${n}`);

/** Whether what the films have reported so far can be ranked: a young total is not behind an old one. */
export const settled = (bench: Bench, runs: Run[]) => !runs.some((run) => showing(bench, run));

export type Cell = { reading: Measure; leads: boolean; change: ReturnType<NonNullable<Key["change"]>> } | null;
/** A key number of every film, with its leaders and each rival's change against the judged film. Films that print the
 *  same lead together, whatever lies under the rounding. */
export function compare(key: Key, runs: Run[], bench: Bench): Cell[] {
  const readings = runs.map((run) => measures(run, bench)[key.of]), known = readings.filter((r) => r !== null);
  const final = SHAPE.includes(key) || settled(bench, runs);
  const top = known.length > 1 && final ? key.text(known.reduce((a, b) => (key.lowest ? b.value < a.value : b.value > a.value) ? b : a), "en") : null;
  return readings.map((reading, i) => reading && {
    reading, leads: key.text(reading, "en") === top,
    change: i && readings[0] && final && key.change ? key.change(reading, readings[0]) : null,
  });
}
