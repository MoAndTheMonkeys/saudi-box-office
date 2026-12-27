# The rules a report must pass

Code: `pipeline/sbo/report.py` (one report), `films.py` (across reports), `prices.py` (ticket prices), `gate.py` (what may be merged). A check that fires is a flag: the value is published with a red mark and the reason until a reviewer settles it ([ADR 0005](adr/0005-an-audit-publishes-and-an-unverified-number-is-marked.md)).

**Tolerance.** A figure is printed rounded: "20.1M" is 20,100,000 to the nearest 100,000. A sum may miss by the full precisions of the values in it added up.

## Within a report

- Ranks 1 to 10 appear once each, and weekly revenue does not rise with rank. Ties are allowed.
- The top 10 add up to no more than the market, and at least ten films were screened.
- A film's total is at least its week.
- The report runs Sunday to Saturday. The printed dates are read as a pair in either order, because readers disagree on the order of an Arabic range.
- The printed month label is the month that holds most of the week's days ([ADR 0002](adr/0002-month-follows-the-printed-label.md)).
- Every number agrees between the Arabic and the English edition.

## Across reports

- **The next week:** the week counter rises by one. The total is last week's total plus this week, inside a soft band, because the Commission revises its totals: down 3% or up 25% (`BAND` and `BAND_UP`, set from the 1,652 pairs held on 7 December 2026). A miss inside the band is noted, with no mark.
- **After a gap:** the counter rises by the weeks that passed, and the total is at least the last one plus this week.
- **A run's first entry** sets its total. Nothing earlier is compared with it.

## Ticket prices

Revenue divided by tickets, both for the week or both so far. A pair is screened only when the whole interval its rounding allows lies outside SAR 25 to 90.

- A screened pair goes to an internal queue (`price_review` in `data/review.json`), with no public mark, when nothing contradicts it: both reads and the audit agree, nothing else on the row or the market is flagged, and the price is 0.4 to 2 times the week's market average. The market average says nothing about a film's whole run, so of the totals only an opening week's qualifies.
- Any other screened pair is flagged in public as an unusual ticket price, on both figures.
- A reviewer may accept a pair with a reason in both languages, and the site gives it a grey ring. A changed source, run, price or market opens it again. An average alone never proves a promotion, and never corrects a printed figure.

## Publication

- A report is published when it is complete, each of its images has two reads, and an independent model that made neither has transcribed the image.
- A published report stands as it was published while a new image of it (another edition, a replaced file, a new cut) lacks a whole read or an audit.
- Reports are published oldest first, and nothing new while a source is held. An older report that arrives late does not hold back the ones already out.
- A published value, its precision, its film, its run and the title each edition printed change only through an entry under `corrections` in `data/decisions.json`, with the old value, the new one, the date and the reason. `data/corrections.json` is the log the site shows.
