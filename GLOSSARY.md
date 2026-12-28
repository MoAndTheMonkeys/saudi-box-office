# Saudi Box Office

The language of a public Arabic and English site that turns the Saudi Film Commission's weekly box office reports into trustworthy figures and charts. Arabic terms are the ones the site shows.

## Reports and sources

**Report week** (أسبوع التقرير):
A Sunday-to-Saturday slot, named by the date it ends. It exists whether or not a report was published for it.
_Avoid_: week (alone), publication date

**Report** (تقرير):
The Commission's weekly box office publication for one report week. Its printed label ("fifth week of April") sets the report week's month and year.
_Avoid_: image, infographic, week

**Edition** (نسخة):
One language version of a report: Arabic or English. Editions of one report carry the same numbers.
_Avoid_: version, translation

**Revision** (إصدار معدّل):
The Commission's reissue of one edition, which replaces the earlier image of that edition.
_Avoid_: correction, update, V2

**Source** (مصدر):
One stored image, meaning one revision of one edition. Every published figure cites a source.
_Avoid_: file, raw

**No report** (لا يوجد تقرير):
A report week with no report on the Commission's pages when we last checked, while a later report exists.
_Avoid_: not in top 10, zero, missing data

## Films

**Film** (فيلم):
One motion picture. It has one permanent identity, however its title is spelled or in whatever script it is printed.
_Avoid_: title, movie

**Run** (فترة العرض):
One Saudi theatrical release of a film. A re-release is a new run of the same film. Cumulative figures belong to a run.
_Avoid_: release (alone), engagement

**Entry** (إدخال):
One film's row in one report: its rank and printed figures for that report week.
_Avoid_: row, record, listing

**Week in release** (أسبوع العرض):
The counter printed on a film's card ("Week 8").
_Avoid_: week (alone), age

**Country** (الدولة):
The country of the single flag the Commission prints on an entry. It does not say whether that means production, origin or distribution.
_Avoid_: origin, nationality, production country

**Not in top 10** (خارج أعلى 10):
A report exists for the report week, but the film has no entry in it.
_Avoid_: no report, zero

## Scopes and figures

**Market** (السوق):
The whole Saudi box office in a report week, as printed in the report's header: revenue, tickets sold and films screened.
_Avoid_: total (without scope), industry

**Top 10** (أعلى 10):
The ten entries of a report. Every per-film figure and every printed country describes the top 10 only. A share, of a film or a country, is of the market's revenue; a country's is a floor, because the films outside the top 10 have no country.
_Avoid_: market share, chart

**Total so far** (الإجمالي حتى الآن):
A run's latest printed cumulative revenue. The film page and Compare date it by the last day of its report week ("through 19 Dec 2026").
_Avoid_: lifetime gross, final total

**Opening week** (أسبوع الافتتاح):
A run's entry with week in release 1, when that entry was reported.
_Avoid_: opening weekend, debut (when week 1 was not reported)

**First full week** (أول أسبوع كامل):
A run's entry with week in release 2. Week 1 is often only a few days, because films open on Thursday and a report week ends on Saturday.
_Avoid_: opening week, second week

**Hold** (الصمود):
A run's week 3 revenue as a share of its week 2 revenue, when both weeks were reported.
_Avoid_: drop, retention

## Review

**Flagged** (بحاجة لمراجعة):
A value the reading checks or the audit could not confirm. It does not hold its report back: the value is published as not verified, with a red mark and the reason, until a reviewer settles it (ADR 0005). The exception is a flag for a missing or incomplete read of an image: it holds its report back, because the report cannot be built without that read (`BLOCKING` in `pipeline/sbo/report.py`).
_Avoid_: error, warning

**Published** (منشور):
A report that is complete and audited by an independent model, and which the site shows. Any value still flagged carries a red mark (ADR 0005).
_Avoid_: live, final

**Correction** (تصحيح):
Our change to a value already published, recorded with the old value, the new value, the date and the reason.
_Avoid_: revision, fix, edit
