// Words, numbers and dates in both languages. One formatter for every figure on the site.
import type { Field } from "./data";
export type Lang = "en" | "ar";
export const LANGS: Lang[] = ["ar", "en"];
export const t = (lang: Lang, en: string, ar: string) => (lang === "ar" ? ar : en);

const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const ORD_EN = ["", "First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
const ORD_AR = ["", "الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس"];

export const month = (m: number, lang: Lang, short = false) => (lang === "ar" ? MONTHS_AR[m - 1] : short ? MONTHS_EN[m - 1].slice(0, 3) : MONTHS_EN[m - 1]);

const parse = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
};
export const addDays = (iso: string, n: number) => {
  const { y, m, d } = parse(iso);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** "21 Nov" or "21 Nov 2026" */
export function day(iso: string, lang: Lang, year = false) {
  const { y, m, d } = parse(iso);
  return `${d} ${month(m, lang, true)}${year ? ` ${y}` : ""}`;
}

/** "15–21 Nov 2026", or "27 Sep – 3 Oct 2026" across months */
export function weekRange(end: string, lang: Lang) {
  const e = parse(end);
  const s = parse(addDays(end, -6));
  return s.m === e.m ? `${s.d}–${e.d} ${month(e.m, lang, true)} ${e.y}` : `${s.d} ${month(s.m, lang, true)} – ${e.d} ${month(e.m, lang, true)} ${e.y}`;
}

/** The Commission's own wording: "Third Week of November" / "الأسبوع الثالث من نوفمبر" */
export function weekLabel(w: { month: string; ordinal: number }, lang: Lang) {
  const m = Number(w.month.slice(5));
  return lang === "ar" ? `الأسبوع ${ORD_AR[w.ordinal]} من ${MONTHS_AR[m - 1]}` : `${ORD_EN[w.ordinal]} Week of ${MONTHS_EN[m - 1]}`;
}


/** A figure at the precision it was printed with: 20.1M / 20.1 مليون, 389.5K / 389.5 ألف. */
export function num(v: number, lang: Lang, precision = 1): string {
  const scaled = (unit: number, en: string, ar: string) => {
    const decimals = Math.max(1, Math.min(2, Math.round(Math.log10(unit / Math.max(1, precision)))));
    const n = (v / unit).toFixed(decimals); // "3M" was printed to one decimal by the layout's convention, so it shows as 3.0
    return lang === "ar" ? `${n} ${ar}` : `${n}${en}`;
  };
  if (Math.abs(v) >= 1_000_000) return scaled(1_000_000, "M", "مليون");
  if (Math.abs(v) >= 1_000) return scaled(1_000, "K", "ألف");
  return String(v);
}
export const sar = (v: number, lang: Lang, precision = 1) => (lang === "ar" ? `${num(v, lang, precision)} ريال` : `SAR ${num(v, lang, precision)}`);

/** A percentage as text, kept together in either direction of writing. After an Arabic word a bare "23%" is drawn
 *  as "%23" (the digits become an Arabic number and the sign leaves them); the two marks around it stop that, so every
 *  percentage on the site reads "23%". */
export const pct = (n: number | string, lang: Lang) => (lang === "ar" ? `\u2066${n}%\u2069` : `${n}%`);
/** A change as a whole percentage. A fall of 99.8% is not 100%: from 99.5% up it keeps one decimal, rounded as any
 *  figure is (99.795 reads "99.8%"), and stops at "99.9%": nothing less than all of it reads "100%". */
export const wholePct = (p: number) => (p >= 99.5 && p < 100 ? Math.min(99.9, Math.round(p * 10) / 10) : Math.round(p));

/** Counting words. Arabic has a form for each kind of number: 1 فيلم واحد, 2 فيلمان, 3 to 10 أفلام, 11 to 99 فيلمًا,
 *  100 to 102 فيلم, and then by the last two digits: the plural categories of Intl.PluralRules. */
export type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
export const COUNT = {
  film: { en: { one: "{n} film", other: "{n} films" }, ar: { zero: "لا أفلام", one: "فيلم واحد", two: "فيلمان", few: "{n} أفلام", many: "{n} فيلمًا", other: "{n} فيلم" } },
  week: { en: { one: "{n} week", other: "{n} weeks" }, ar: { zero: "لا أسابيع", one: "أسبوع واحد", two: "أسبوعان", few: "{n} أسابيع", many: "{n} أسبوعًا", other: "{n} أسبوع" } },
  report: { en: { one: "{n} report", other: "{n} reports" }, ar: { zero: "لا تقارير", one: "تقرير واحد", two: "تقريران", few: "{n} تقارير", many: "{n} تقريرًا", other: "{n} تقرير" } },
  decision: { en: { one: "{n} decision", other: "{n} decisions" }, ar: { zero: "لا قرارات", one: "قرار واحد", two: "قراران", few: "{n} قرارات", many: "{n} قرارًا", other: "{n} قرار" } },
  figure: { en: { one: "{n} figure", other: "{n} figures" }, ar: { zero: "لا أرقام", one: "رقم واحد", two: "رقمان", few: "{n} أرقام", many: "{n} رقمًا", other: "{n} رقم" } },
} satisfies Record<string, Record<Lang, Forms>>;
export type Noun = keyof typeof COUNT;
const RULES = { en: new Intl.PluralRules("en"), ar: new Intl.PluralRules("ar") };
/** "1 film", "354 films"; "فيلم واحد", "5 أفلام", "354 فيلمًا". */
export const count = (n: number, noun: Noun, lang: Lang) => { const f: Forms = COUNT[noun][lang]; return (f[RULES[lang].select(n)] ?? f.other).replace("{n}", String(n)); };

export type Fig = { value: number; precision: number };
/** A figure made of others, between the lowest and the highest that their rounding allows. */
export type Bounds = { value: number; low: number; high: number };
export type Change = { kind: "up" | "down" | "flat" | "unclear"; pct: number | null };

/** Whether printed text reads as a whole count by the pipeline's own rule, pipeline/sbo/figures.py parse_figure with a
 *  unit of 1: "57", "(3)", "١٬٢٣٤", with direction marks or a currency word, but no scale word and no decimals. */
const wholeCount = (text: string): boolean => {
  // Any script's digit is a digit, as Python's \d reads it; only the shape is read here, so each becomes 0.
  const t = text.replace(/\p{Nd}/gu, "0").replace(/٫/g, ".").replace(/٬/g, ",").replace(/[\u200e\u200f]/g, "").trim();
  const m = /(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/.exec(t);
  if (!m) return false;
  const around = t.slice(0, m.index) + " " + t.slice(m.index + m[0].length);
  const words = around.toLowerCase().replace(/[^a-z\u0600-\u06ff]/g, "").replaceAll("ريال", "").replaceAll("sar", "");
  return !/[\d.,]/.test(around) && words === "" && !m[1].includes(".");
};

/** A figure and its rounding. A rounded figure ("20.1M") carries the unit it was printed to; a field with none is a
 *  count printed whole ("57" films, week 3), which is exact: its precision is 0. A field with no precision whose value
 *  was taken from anything but a whole count stops the build, so a rounded figure can never pass as exact. */
export const fig = (f: Field<number>): Fig => {
  if (f.precision != null) return { value: f.value!, precision: f.precision };
  // the text the value was taken from: what a reviewer set, else the chosen edition's print (another edition's is only a witness)
  const said = f.status === "reviewed" && f.set != null ? f.set : (f.printed[f.chosen] ?? "");
  if (f.value != null && !wholeCount(said)) throw new Error(`A figure with no precision was printed as "${said}": only a whole count is exact. Give it the precision it was printed at.`);
  return { value: f.value!, precision: 0 };
};

const bounds = (f: Fig | Bounds): Bounds => ("low" in f ? f : { value: f.value, low: Math.max(0, f.value - f.precision), high: f.value + f.precision });
/** One figure over another. */
export function over(a: Fig | Bounds, b: Fig | Bounds): Bounds {
  const n = bounds(a), d = bounds(b);
  return { value: n.value / d.value, low: n.low / d.high, high: d.low > 0 ? n.high / d.low : Infinity };
}

/** Whether its rounding could move a share by more than a point, so that it is printed as "≈": a figure is within half its
 *  printed unit, so within half its bounds. */
export const rough = ({ value, low, high }: Bounds) => Math.max(high - value, value - low) > 0.02;

/**
 * A change between two figures. "Up" or "down" only when the printed rounding allows it; the percentage
 * is left out when rounding alone could move it by more than 5 points.
 */
export function change(now: Fig | Bounds, before: Fig | Bounds): Change {
  if (before.value <= 0) return { kind: "unclear", pct: null };
  const ratio = over(now, before), lo = ratio.low - 1, hi = ratio.high - 1, mid = ratio.value - 1;
  // two equal rounded figures are not "no change": only exact counts (precision 0, fig above) can be flat
  if (lo <= 0 && hi >= 0) return lo === hi ? { kind: "flat", pct: 0 } : { kind: "unclear", pct: null };
  const pct = Math.max(hi - mid, mid - lo) * 100 > 5 ? null : wholePct(Math.abs(mid) * 100);
  return { kind: mid > 0 ? "up" : "down", pct };
}

/** A part of a whole, from printed figures. A figure is within half its printed unit, so the share lies between `lo` and
 *  `hi`; `pct` is the whole percentage, or null when the rounding could move it by more than a point. */
export function share(part: Fig, rest: Fig) {
  const of = (sign: number) => {
    const a = Math.max(0, part.value + (sign * part.precision) / 2), b = Math.max(0, rest.value - (sign * rest.precision) / 2);
    return a + b ? (100 * a) / (a + b) : 0;
  };
  const value = of(0), lo = of(-1), hi = of(1);
  return { value, lo, hi, pct: Math.max(hi - value, value - lo) > 1 ? null : Math.round(value) };
}
/** Printed figures added up, with their combined rounding. */
export const sum = (figs: Fig[]): Fig => ({ value: figs.reduce((a, f) => a + f.value, 0), precision: figs.reduce((a, f) => a + f.precision, 0) });

/** The word for each kind of change, English then Arabic. */
export const CHANGE_WORD: Record<Change["kind"], [string, string]> = { up: ["Up", "ارتفاع"], down: ["Down", "انخفاض"], flat: ["No change", "بلا تغيير"], unclear: ["Change unclear", "التغيّر غير واضح"] };

const COUNTRIES: Record<string, [string, string]> = {
  SA: ["Saudi Arabia", "السعودية"], EG: ["Egypt", "مصر"], US: ["USA", "أمريكا"], IN: ["India", "الهند"], JP: ["Japan", "اليابان"],
  GB: ["UK", "بريطانيا"], FR: ["France", "فرنسا"], KR: ["South Korea", "كوريا الجنوبية"], CN: ["China", "الصين"], KW: ["Kuwait", "الكويت"],
  AE: ["UAE", "الإمارات"], LB: ["Lebanon", "لبنان"], RU: ["Russia", "روسيا"], CA: ["Canada", "كندا"], AU: ["Australia", "أستراليا"],
  DE: ["Germany", "ألمانيا"], IT: ["Italy", "إيطاليا"], ES: ["Spain", "إسبانيا"], TR: ["Türkiye", "تركيا"], PK: ["Pakistan", "باكستان"],
  PH: ["Philippines", "الفلبين"], ID: ["Indonesia", "إندونيسيا"], TH: ["Thailand", "تايلاند"], JO: ["Jordan", "الأردن"], IQ: ["Iraq", "العراق"],
  SY: ["Syria", "سوريا"], TN: ["Tunisia", "تونس"], MA: ["Morocco", "المغرب"], PS: ["Palestine", "فلسطين"], BH: ["Bahrain", "البحرين"],
  QA: ["Qatar", "قطر"], OM: ["Oman", "عُمان"], IE: ["Ireland", "أيرلندا"], NZ: ["New Zealand", "نيوزيلندا"], MX: ["Mexico", "المكسيك"],
  BR: ["Brazil", "البرازيل"], HK: ["Hong Kong", "هونغ كونغ"], TW: ["Taiwan", "تايوان"], BE: ["Belgium", "بلجيكا"], NL: ["Netherlands", "هولندا"],
  SE: ["Sweden", "السويد"], NO: ["Norway", "النرويج"], DK: ["Denmark", "الدنمارك"], FI: ["Finland", "فنلندا"], IR: ["Iran", "إيران"],
  SD: ["Sudan", "السودان"], DZ: ["Algeria", "الجزائر"], LY: ["Libya", "ليبيا"], YE: ["Yemen", "اليمن"], BD: ["Bangladesh", "بنغلاديش"], UA: ["Ukraine", "أوكرانيا"],
};
/** Has the site a name for this country? An announced film's country comes from TMDB, and an unknown one is left out. */
export const knownCountry = (cc: string | null) => cc !== null && cc in COUNTRIES;
export function countryName(cc: string | null, lang: Lang) {
  if (!cc) return "";
  if (!COUNTRIES[cc]) throw new Error(`No name for country code ${cc}: add it to COUNTRIES in fmt.ts before building`);
  return COUNTRIES[cc][lang === "ar" ? 1 : 0];
}
/** The newest check of the Commission's pages recorded in the data a page was built from (sources.json, last_checked). */
export const lastCheck = (iso: string, lang: Lang) => t(lang, `last check before this page was built: ${day(iso.slice(0, 10), lang, true)}`, `آخر تحقق قبل بناء هذه الصفحة: ${day(iso.slice(0, 10), lang, true)}`);
/** What stands in the place of a week whose report is not shown. A week with none says only what the Commission's
 *  pages hold: a report may have been published and taken down, so the site never says that none was published. */
export const noReport = (status: "checking" | "none" | "report" | "before", lang: Lang) =>
  status === "checking" ? t(lang, "report being checked", "التقرير قيد المراجعة") : status === "before" ? t(lang, "before the first report", "قبل أول تقرير") : t(lang, "no report on the Commission's pages", "لا يوجد تقرير في صفحات الهيئة");
