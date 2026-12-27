"""A pretend report image, for the tests of the cutter: ten striped cards on a plain ground, each with a poster of one
colour. The numbers are measured on the Commission's reports, apart from the code's own."""

import io

from PIL import Image, ImageDraw

SIZE = (1000, 2116)  # the shape most reports have
GROUND = (20, 30, 40)
Columns = tuple[float, ...]
STD: Columns = (
    0.178,
    0.339,
    0.499,
    0.659,
    0.820,
)  # the centres of the five cards, from the left, until December 2026
WIDE: Columns = (0.127, 0.313, 0.500, 0.687, 0.873)  # and in the design of the fourth week of December 2026
CARDS = ((0.37, 0.63), (0.66, 0.90))  # the two rows of cards, top and bottom
# for each design: half the width of a card's print, the two rows of posters, and half a poster's width
PRINT = {
    STD: (0.060, ((0.399, 0.474), (0.669, 0.745)), 0.053),
    WIDE: (0.076, ((0.394, 0.476), (0.670, 0.752)), 0.066),
}


def colour(rank: int) -> tuple[int, int, int]:
    """The colour of one film's poster."""
    return (25 * rank, 255 - 25 * rank, 128)


def rank_at(row: int, col: int, lang: str = "ar") -> int:
    """The rank printed on a card. The Arabic edition runs right to left."""
    return row * 5 + (5 - col if lang == "ar" else col + 1)


def report(columns: Columns, lang: str = "ar") -> bytes:
    im = Image.new("RGB", SIZE, GROUND)
    draw, (w, h) = ImageDraw.Draw(im), SIZE
    card, rows, half = PRINT.get(columns, PRINT[WIDE])
    for row, (top, bottom) in enumerate(CARDS):
        for col, c in enumerate(columns):
            for y in range(round(h * top), round(h * bottom), 12):  # print, as a card's text and figures are
                draw.rectangle((w * (c - card), y, w * (c + card), y + 5), fill=(150, 160, 170))
            box = (w * (c - half), h * rows[row][0], w * (c + half), h * rows[row][1])
            draw.rectangle(box, fill=colour(rank_at(row, col, lang)))
    out = io.BytesIO()
    im.save(out, "PNG")
    return out.getvalue()
