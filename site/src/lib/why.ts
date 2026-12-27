// Why a number is not verified: one short reason per check, shown on the red mark beside the number.
import { CHANGE_WORD, type Change, type Lang } from "./fmt.ts";

const WHY: Record<string, [string, string]> = {
  value: ["The printed value has more than one possible reading", "تحتمل القيمة المطبوعة أكثر من قراءة"],
  cum_band: ["The printed total is not last week's total plus this week", "الإجمالي المطبوع لا يساوي إجمالي الأسبوع الماضي زائد هذا الأسبوع"],
  cum_fell: ["The printed total is lower than an earlier total plus this week", "الإجمالي المطبوع أقل من إجمالي سابق زائد هذا الأسبوع"],
  cum_below_week: ["The total is below this week's own figure", "الإجمالي أقل من رقم هذا الأسبوع"],
  price_week: ["Reported revenue and tickets imply an unusual average ticket price", "تُظهر الإيرادات والتذاكر المنشورة متوسط سعر غير معتاد للتذكرة"],
  price_total: ["Reported totals imply an unusual average ticket price", "تُظهر الإجماليات المنشورة متوسط سعر غير معتاد للتذكرة"],
  identity: ["Not sure this is the same film as in other weeks", "غير مؤكد أنه الفيلم نفسه في الأسابيع الأخرى"],
  week_counter: ["The printed week number does not follow the film's last report", "رقم الأسبوع المطبوع لا يتبع آخر تقرير للفيلم"],
  top10_above_market: ["The top 10 add up to more than the market", "مجموع أعلى 10 يتجاوز إجمالي السوق"],
  films_below_10: ["Fewer than ten films printed as screened", "عدد الأفلام المعروضة المطبوع أقل من عشرة"],
  dates_unsure: ["The printed dates are hard to read", "التواريخ المطبوعة غير واضحة"],
  label: ["The printed week label is unclear", "عنوان الأسبوع المطبوع غير واضح"],
  label_month: ["The printed week label does not fit the calendar", "عنوان الأسبوع المطبوع لا يطابق التقويم"],
  rank_order: ["A lower rank is printed with a higher figure", "مركز أدنى مطبوع برقم أعلى"],
  audit: ["A separate check gave a different reading", "أعطى فحص مستقل قراءة مختلفة"],
  correction: ["The sources no longer give what was published", "المصادر لم تعد تعطي ما نُشر"],
  unsure_unmatched: ["Part of the report is hard to read", "جزء من التقرير غير واضح"],
  missing_read: ["A reading of one of this report's images is missing", "إحدى قراءات صور هذا التقرير مفقودة"],
  incomplete_read: ["A reading of one of this report's images is incomplete", "إحدى قراءات صور هذا التقرير ناقصة"],
};
const OTHER: [string, string] = ["This value failed a check", "هذه القيمة لم تجتز أحد الفحوص"];

const PRICE = new Set(["price_week", "price_total"]);
const SUMS = new Set([...PRICE, "cum_band", "cum_fell", "cum_below_week", "week_counter", "label_month", "rank_order", "top10_above_market", "films_below_10"]);
const HEAD: Record<string, [string, string]> = { price: ["Unusual ticket price", "سعر تذكرة غير معتاد"], sums: ["Does not add up", "الأرقام لا تتطابق"], other: ["Not verified", "غير مؤكد"] };
/** A price outside the expected range does not by itself prove an arithmetic error. */
export const doubt = (kinds: string[], lang: Lang) =>
  HEAD[kinds.every((k) => PRICE.has(k)) ? "price" : kinds.every((k) => SUMS.has(k)) ? "sums" : "other"][lang === "ar" ? 1 : 0];

export const why = (kind: string, lang: Lang) => (WHY[kind] ?? OTHER)[lang === "ar" ? 1 : 0];
/** The amber mark's two lines: what the Commission printed, and what is shown in its place. `{x}` is the printed text. */
export const FIX: { head: [string, string]; text: [string, string] } = {
  head: ['Printed "{x}"', "المطبوع «{x}»"],
  text: ["Shown: the figure that fits the film's other weeks", "المعروض: الرقم المتسق مع بقية أسابيع الفيلم"],
};
export const SETTLED = {
  kept: ["Checked and kept", "فُحص وأُبقي"],
  chose: ["Reading confirmed", "تأكدت القراءة"],
  misread: ["Transcription corrected", "صُحّحت القراءة"],
};
/** Why a change shows no percentage, or no direction: the heading says what is known ("{dir}" is the direction's
 *  word), the line why the rest is not. "floor" is Compare's: a count with a plus. */
type ChangeWhy = "hidden" | "tiny" | "unclear" | "same" | "floor";
const CHANGE: Record<ChangeWhy, { head: [string, string]; text: [string, string] }> = {
  hidden: { head: ["{dir}, by an unknown share", "{dir} بنسبة غير معروفة"],
    text: ["The figures are rounded as printed, and the rounding alone could move the percentage by more than 5 points, so it is left out.", "الأرقام مقرّبة كما طُبعت، والتقريب وحده قد يحرّك النسبة أكثر من 5 نقاط، لذلك لا تُذكر."] },
  tiny: { head: ["{dir}, by under half a percent", "{dir} بأقل من نصف في المئة"],
    text: ["The change is too small to show as a whole percentage.", "التغيّر أصغر من أن يظهر نسبةً كاملة."] },
  unclear: { head: [CHANGE_WORD.unclear[0], CHANGE_WORD.unclear[1]],
    text: ["The figures are rounded as printed, and the two are too close for the rounding to tell up from down.", "الأرقام مقرّبة كما طُبعت، والرقمان متقاربان فلا يبيّن التقريب هل ارتفع الرقم أم انخفض."] },
  same: { head: [CHANGE_WORD.flat[0], CHANGE_WORD.flat[1]], text: ["The same count both times.", "العدد نفسه في المرتين."] },
  floor: { head: ["{dir}, by an unknown share", "{dir} بنسبة غير معروفة"],
    text: ["A count with a plus is a floor: the film may have had more weeks, so only the direction is sure.", "الرقم الذي تليه علامة + حدّ أدنى: ربما كان للفيلم أسابيع أكثر، فالمؤكد هو الاتجاه وحده."] },
};
/** The reason a change on the page carries (Delta.astro), or null when it shows its percentage. `floor`: one of its two
 *  counts is a minimum (Compare). */
export function changeWhy(c: Change & { floor?: boolean }, lang: Lang): { head: string; text: string } | null {
  const kind: ChangeWhy | null = c.kind === "unclear" ? "unclear" : c.kind === "flat" ? "same" : c.floor ? "floor" : c.pct === null ? "hidden" : c.pct === 0 ? "tiny" : null;
  if (!kind) return null;
  const i = lang === "ar" ? 1 : 0;
  return { head: CHANGE[kind].head[i].replace("{dir}", CHANGE_WORD[c.kind][i]), text: CHANGE[kind].text[i] };
}
/** One mark beside a value: red for an open check, amber for a figure the Commission printed otherwise, grey for a value
 *  a decision settled. `path` is the value as review.json names it. */
export type Mark = { tone: "red" | "amber" | "grey"; path: string; head: string; lines: string[] };
const side = (lang: Lang) => (lang === "ar" ? 1 : 0);
export const redMark = (path: string, kinds: string[], lang: Lang): Mark =>
  ({ tone: "red", path, head: doubt(kinds, lang), lines: kinds.map((k) => why(k, lang)) });
export const amberMark = (path: string, printed: string, lang: Lang): Mark =>
  ({ tone: "amber", path, head: FIX.head[side(lang)].replace("{x}", printed), lines: [FIX.text[side(lang)]] });
export const greyMark = (path: string, settled: { how: keyof typeof SETTLED; reason: readonly [string, string] }[], lang: Lang): Mark =>
  ({ tone: "grey", path, head: SETTLED[settled.find((s) => s.how !== "kept")?.how ?? "kept"][side(lang)], lines: settled.map((s) => s.reason[side(lang)]) });
