// Public explanations use the same keys as decisions.json. Never fall back to an internal note:
// a new decision can be published before its specific explanation has been translated.
type Reason = readonly [string, string];
const firstWeek: Reason = [
  "In the opening week the weekly revenue and total are the same. The weekly figure is in thousands.",
  "في أسبوع الافتتاح يتساوى إيراد الأسبوع والإجمالي. ورد إيراد الأسبوع بالآلاف.",
];
const reasons: Record<string, Reason> = {
  "2024-05-04/audit/entries/10/title": [
    "The report spells the title عالماشي.",
    "ورد عنوان الفيلم في التقرير «عالماشي».",
  ],
  "2024-07-06/dates_unsure/label": [
    "The first week of July runs from Sunday 30 June to Saturday 6 July 2024. The report abbreviates the dates to 30–6.",
    "يمتد الأسبوع الأول من يوليو من الأحد 30 يونيو إلى السبت 6 يوليو 2024. اختصر التقرير التاريخين إلى 30–6.",
  ],
  "2025-07-12/audit/label": [
    "The printed dates do not span a full week. The heading identifies the second week of July.",
    "التاريخان المطبوعان لا يغطيان أسبوعًا كاملًا. يحدّد العنوان الأسبوع الثاني من يوليو.",
  ],
  "2025-07-12/dates_unsure/label": [
    "The films’ weeks in release in the preceding and following reports confirm 6–12 July 2025.",
    "تؤكد أرقام أسابيع عرض الأفلام في التقريرين السابق واللاحق أن الفترة هي 6–12 يوليو 2025.",
  ],
  "2026-01-03/dates_unsure/label": [
    "The printed dates cross the year boundary, from Sunday 28 December 2025 to Saturday 3 January 2026.",
    "يمتد أسبوع التقرير بين عامين، من الأحد 28 ديسمبر 2025 إلى السبت 3 يناير 2026.",
  ],
  "2024-06-01/entries/2/weeks_in_release": [
    "The previous three reports show weeks 5, 6 and 7, and the next shows week 9. This is week 8.",
    "وردت الأسابيع 5 و6 و7 في التقارير الثلاثة السابقة والأسبوع 9 في التقرير التالي، فهذا الأسبوع هو الثامن.",
  ],
  "2024-07-20/entries/5/weeks_in_release": [
    "The report repeats week 5. The reports on either side show weeks 5 and 7, placing this one in week 6.",
    "كرّر التقرير الأسبوع 5. ورد الأسبوع 5 في التقرير السابق والأسبوع 7 في التالي، فهذا هو الأسبوع 6.",
  ],
  "2024-08-24/entries/2/title": [
    "The report places X to the right of مراتي. Later reports confirm this title order.",
    "طُبع حرف X على يمين كلمة «مراتي»، وتؤكد التقارير اللاحقة ترتيب العنوان.",
  ],
  "2024-11-16/entries/9/weeks_in_release": [
    "Weeks 1 and 2 preceded this report. Adding SAR 508.6K to SAR 1.7M gives the printed week 3 total of SAR 2.2M after rounding.",
    "سبق هذا التقرير أسبوعا العرض الأول والثاني. بإضافة 508.6 ألف ريال إلى 1.7 مليون ريال نحصل بعد التقريب على إجمالي الأسبوع الثالث المطبوع، وهو 2.2 مليون ريال.",
  ],
  "2025-01-25/entries/9/title": ["The report prints الخرزيز as one word.", "طُبعت كلمة «الخرزيز» في التقرير كلمةً واحدة."],
  "2025-02-01/entries/10/title": ["The last letter of الخرزيز in the report is ز.", "تنتهي كلمة «الخرزيز» في التقرير بحرف الزاي."],
  "2025-07-05/entries/9/cum_revenue": [
    "The total must be in millions. This week alone earned SAR 548.5K and the next report gives a total of SAR 20.7M.",
    "الإجمالي بالملايين، فإيراد هذا الأسبوع وحده 548.5 ألف ريال، وبلغ الإجمالي في التقرير التالي 20.7 مليون ريال.",
  ],
  "2025-09-06/entries/8/rating": [
    "The rating is blurred here. All six other reports for this film show R18.",
    "التصنيف غير واضح هنا. ورد التصنيف R18 في التقارير الستة الأخرى للفيلم.",
  ],
  "2025-09-06/entries/9/rating": [
    "Enlarging the blurred rating in the report confirms R18.",
    "اتضح بعد تكبير شارة التصنيف في التقرير أنها R18.",
  ],
  "2025-10-11/entries/10/cum_revenue": firstWeek,
  "2025-10-18/entries/4/cum_revenue": firstWeek,
  "2025-12-20/entries/8/cum_revenue": firstWeek,
  "2026-01-03/entries/7/title": [
    "The three dots above ث confirm the spelling الثعبان.",
    "تؤكد النقاط الثلاث فوق الثاء كتابة كلمة «الثعبان».",
  ],
  "2026-06-06/entries/9/cum_revenue": firstWeek,
  "2026-08-15/entries/6/week_revenue": [
    "The opening week’s 24.3K tickets and SAR 1.3M total confirm weekly revenue of SAR 1.3M.",
    "تؤكد مبيعات أسبوع الافتتاح البالغة 24.3 ألف تذكرة والإجمالي البالغ 1.3 مليون ريال أن إيراد الأسبوع 1.3 مليون ريال.",
  ],
  "2026-09-05/entries/6/title": [
    "The English title is cut off at the edge. The full title elsewhere in the same report confirms the first letter.",
    "لم يظهر أول العنوان الإنجليزي عند الحافة. يؤكد العنوان الكامل في موضع آخر من التقرير نفسه الحرف الأول.",
  ],
};

export function publicReason(key: string, fixed = false, explanation?: Reason): Reason {
  if (explanation) return explanation;
  return reasons[key] ?? (fixed
    ? ["The printed figure conflicts with the other figures for this film.", "الرقم المطبوع لا يتفق مع بقية أرقام الفيلم."]
    : ["The value was checked against the original report.", "رُوجعت القيمة بالرجوع إلى التقرير الأصلي."]);
}
