"""Printed text to values: figures, titles, week labels and date ranges. Pure functions, no I/O."""

from __future__ import annotations

import datetime as dt
import re
import unicodedata
from decimal import Decimal

ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫٬", "01234567890123456789.,")
UNITS = {"مليون": 1_000_000, "ألف": 1_000, "الف": 1_000, "m": 1_000_000, "k": 1_000, "": 1}
FIRST_WEEK_END = dt.date(2024, 5, 4)  # the Commission's series starts with the week 28 Apr to 4 May 2024
# a sequel's number written as a Roman numeral; "i" is left out, as it is also an English word ("I, Robot")
ROMAN = {"ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7, "viii": 8, "ix": 9, "x": 10}


def parse_figure(text: str) -> tuple[int, int] | None:
    """'4.4 مليون' -> (4400000, 100000): the value and its rounding unit. None when it cannot be converted.

    The layout's convention: a scaled figure printed with no decimal ('3M', '4 مليون') still means one decimal.
    """
    t = str(text).translate(ARABIC_DIGITS).replace("‏", "").replace("‎", "").strip()
    m = re.search(r"(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)", t)
    if not m or re.search(r"[\d.,]", t[: m.start()] + t[m.end() :]):
        return None  # a second number, or a comma that is not a thousands separator ('4,4 مليون'), is not guessed at
    num = m.group(1).replace(",", "")
    rest = re.sub(r"[^a-z؀-ۿ]", "", (t[: m.start()] + " " + t[m.end() :]).lower())
    rest = rest.replace("ريال", "").replace("sar", "")
    if rest not in UNITS:
        return None
    unit = UNITS[rest]
    decimals = len(num.split(".")[1]) if "." in num else 0
    if unit == 1 and decimals:
        return None  # a bare '4.4' has lost its unit; tickets and counts are whole numbers
    if unit > 1 and decimals == 0:
        decimals = 1
    return int(Decimal(num) * unit), max(1, unit // (10**decimals))


def norm_title(s: str) -> str:
    """A title's comparison key: case, marks, spacing and punctuation removed, Arabic letter variants joined."""
    s = str(s).translate(ARABIC_DIGITS).lower()
    s = re.sub(r"[ً-ْـ]", "", s)  # Arabic marks and the tatweel
    s = s.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا").replace("ى", "ي").replace("ة", "ه")
    return re.sub(r"[^a-z0-9؀-ۿ]", "", s)


def is_arabic(s: str) -> bool:
    return bool(re.search(r"[؀-ۿ]", s))


def clean(title: str) -> str:
    return re.sub(r"\s*\([^)]*\)\s*$", "", title).strip()  # "(Re-release)", "(Re:2026)"


def title_numbers(title: str) -> set[int]:
    """The numbers a title carries as words of their own, in any digits or as a Roman numeral: "Mortal Kombat II"
    and "ولاد رزق ٢" both carry 2. A year in closing brackets is not one."""
    words = re.findall(r"[^\W_]+", clean(title).translate(ARABIC_DIGITS).lower())
    return {int(w) if w.isdecimal() else ROMAN[w] for w in words if w.isdecimal() or w in ROMAN}


def another_number(printed: list[str], title: str) -> bool:
    """Do the printed titles and this title both carry numbers, and share none? Then the title is another film of
    the series, however close the letters, even with one title inside the other: "Mortal Kombat III" or
    "Mortal Kombat 3" for a film printed "Mortal Kombat II". The same number, or none, may still name the film."""
    ours = set().union(*(title_numbers(t) for t in printed))
    theirs = title_numbers(title)
    return bool(ours and theirs and not ours & theirs)


def slugify(title: str) -> str:
    t = (
        unicodedata.normalize("NFKD", title.replace("'", "").replace("\u2019", ""))
        .encode("ascii", "ignore")
        .decode()
        .lower()
    )
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")


MONTHS_AR = [
    "يناير",
    "فبراير",
    "مارس",
    "ابريل",
    "مايو",
    "يونيو",
    "يوليو",
    "اغسطس",
    "سبتمبر",
    "اكتوبر",
    "نوفمبر",
    "ديسمبر",
]
MONTHS_EN = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
ORDINALS = (
    ("الاول", "first"),
    ("الثاني", "second"),
    ("الثالث", "third"),
    ("الرابع", "fourth"),
    ("الخامس", "fifth"),
    ("السادس", "sixth"),
)


def _plain(text: str) -> str:
    return str(text).lower().replace("أ", "ا").replace("إ", "ا")


def _months(text: str) -> list[int]:
    """Month names in the order printed, Arabic or English, full or three-letter."""
    names = [*enumerate(MONTHS_AR, 1), *((n, rf"\b{name}[a-z]*") for n, name in enumerate(MONTHS_EN, 1))]
    return [
        n for _, n in sorted((m.start(), n) for n, name in names for m in re.finditer(name, _plain(text)))
    ]


def parse_label(label: str) -> tuple[int | None, int | None]:
    """'الأسبوع الخامس من أبريل' or 'Fifth Week of April' -> (5, 4). A missing part is None."""
    words = re.findall(r"[a-z؀-ۿ]+", _plain(label))
    ordinal = next((n for n, names in enumerate(ORDINALS, 1) if any(name in words for name in names)), None)
    return ordinal, next(iter(_months(label)), None)


def parse_week(label: str, date_range: str, not_after: dt.date) -> list[dt.date]:
    """The Saturdays this printed label and date range can mean. One answer is a reading; none or several is a flag.

    Readers return an Arabic range in either order ('18-24' or '24-18'), with or without month names and the year,
    so the text is never compared. The two day numbers, any months and any years must fit a Sunday-to-Saturday week
    between the start of the series and `not_after`. With no month in the range ('(29-05) 2025'), the label's month
    must hold one end of the week.
    """
    nums = [int(n) for n in re.findall(r"\d+", str(date_range).translate(ARABIC_DIGITS))]
    years = {n for n in nums if 2000 <= n <= 2100}
    days = [n for n in nums if 1 <= n <= 31]
    if len(days) != 2:
        return []
    months, named = set(_months(date_range)), parse_label(label)[1]
    out = []
    for i in range((not_after - FIRST_WEEK_END).days // 7 + 1):
        end = FIRST_WEEK_END + dt.timedelta(days=7 * i)
        start = end - dt.timedelta(days=6)
        both = {start.month, end.month}
        if (
            {start.day, end.day} == set(days)
            and (months == both if months else named is None or named in both)
            and years <= {start.year, end.year}
        ):
            out.append(end)
    return out


def label_month(end: dt.date) -> tuple[int, int, int]:
    """The majority-of-days rule: (year, month, ordinal within the month) of the report week ending on `end`."""
    mid = end - dt.timedelta(days=3)  # the Wednesday: its month holds at least four of the seven days
    return mid.year, mid.month, (mid.day - 1) // 7 + 1
