"""Printed text to values: what is read, and what is not guessed at."""

import datetime as dt

import pytest
from sbo.figures import parse_figure, parse_week


@pytest.mark.parametrize(
    "text, value",
    [
        ("4.4 مليون", (4_400_000, 100_000)),
        ("٤٫٤ مليون", (4_400_000, 100_000)),
        ("3M", (3_000_000, 100_000)),  # a scaled figure printed with no decimal still means one
        ("2.61M", (2_610_000, 10_000)),
        ("100.1 ألف", (100_100, 100)),
        ("1,234", (1234, 1)),
        ("4.4", None),  # it lost its unit
        ("4,4 مليون", None),  # a comma that is no thousands separator
        ("12 34K", None),
        ("??", None),
    ],
)
def test_a_printed_figure_is_its_value_and_rounding_or_nothing(text, value):
    assert parse_figure(text) == value


@pytest.mark.parametrize(
    "label, dates, weeks",
    [
        ("الأسبوع الأول من سبتمبر", "30 أغسطس - 5 سبتمبر 2026", ["2026-09-05"]),
        (
            "الأسبوع الأول من سبتمبر",
            "5 - 30 2026",
            ["2026-09-05"],
        ),  # in either order; the label gives the month
        ("First Week of September", "30 August - 5 September", ["2026-09-05"]),
        ("", "1 - 7 2026", ["2026-02-07", "2026-03-07", "2026-11-07"]),  # a flag, not a reading
        ("الأسبوع الثاني من يوليو", "(07-06) 2025", []),  # misprinted
        ("", "5 2026", []),
    ],
)
def test_a_label_and_a_date_range_give_the_weeks_they_can_mean(label, dates, weeks):
    assert [str(w) for w in parse_week(label, dates, dt.date(2026, 12, 31))] == weeks
