"""The designs the Commission prints its report in: where the header, the ten cards and their posters sit.

A design is known by the image's shape and by where its five card columns are. Two designs share a shape, so the shape
alone does not say whose boxes to cut with: the gaps between a layout's columns must be empty in the image. An image
that fits no layout is held for a person, never cut with another layout's boxes.
"""

from __future__ import annotations

from dataclasses import dataclass
from itertools import pairwise

import numpy as np
from PIL import Image

Band = tuple[float, float]  # top and bottom, as fractions of the image's height
Columns = tuple[float, float, float, float, float]  # the centres of the five cards, as fractions of the width


@dataclass(frozen=True)
class Posters:
    """Where a design prints its posters."""

    rows: tuple[Band, Band]
    centres: Columns
    shape: float  # a poster's height / width
    plate: float = 0.0  # the share of a poster's height that the rating plate covers, at the bottom


@dataclass(frozen=True)
class Layout:
    shape: Band  # the least and the greatest height / width of its images
    header: Band
    row1: Band
    row2: Band
    columns: Columns = (0.178, 0.339, 0.499, 0.659, 0.820)
    posters: Posters | None = None  # None: nobody has measured them, and the site shows the film's title card


LAYOUTS = {
    "tall2024": Layout(shape=(1.96, 2.00), header=(0.110, 0.260), row1=(0.390, 0.655), row2=(0.655, 0.915)),
    "std": Layout(
        shape=(2.10, 2.13),
        header=(0.090, 0.255),
        row1=(0.358, 0.645),
        row2=(0.645, 0.915),
        # measured on Nov W3 2026
        posters=Posters(
            rows=((0.3989, 0.4738), (0.6694, 0.7449)),
            centres=(0.1782, 0.3384, 0.4986, 0.6595, 0.8200),
            shape=1.5,
        ),
    ),
    "long2024": Layout(shape=(2.18, 2.22), header=(0.090, 0.250), row1=(0.358, 0.628), row2=(0.628, 0.900)),
    # From the fourth week of December 2026: std's shape, header and rows, with the cards spread over the whole
    # width, and a rating plate over the foot of each poster. Measured on that report.
    "wide2026": Layout(
        shape=(2.10, 2.13),
        header=(0.090, 0.255),
        row1=(0.358, 0.645),
        row2=(0.645, 0.915),
        columns=(0.1269, 0.3134, 0.5000, 0.6866, 0.8731),
        posters=Posters(
            rows=((0.3939, 0.4759), (0.6702, 0.7523)),
            centres=(0.1269, 0.3134, 0.5000, 0.6866, 0.8731),
            shape=1.32,
            plate=0.07,
        ),
    ),
}
COL_HALF = 0.083  # half the width of a card's crop
# A layout fits an image whose gaps hold under this share of the print its cards hold. In the 141 reports held on
# 27 Dec 2026 an image's own layout gave 0.10 at most, and the other design of the same shape 0.76 at least.
EMPTY = 0.3


def print_in_gaps(im: Image.Image, layout: Layout) -> float:
    """How much is printed between and beside this layout's five columns, against what is printed inside them:
    near 0 when the image is in this layout, and endless when it has no cards at all."""
    w, h = im.size
    rows = im.crop((0, round(h * layout.row1[0]), w, round(h * layout.row2[1]))).convert("L")
    grey = np.asarray(rows.resize((500, 600), Image.Resampling.BOX), dtype=np.float32)
    # for each column of pixels, how much changes down it: print does, the ground between the cards does not
    printed = np.abs(np.diff(grey, axis=0)).mean(axis=0)
    x = (np.arange(printed.size) + 0.5) / printed.size
    cols = layout.columns
    pitch = (cols[-1] - cols[0]) / 4
    gaps = [cols[0] - pitch / 2, *((a + b) / 2 for a, b in pairwise(cols)), cols[-1] + pitch / 2]
    inside = float(np.mean([printed[np.abs(x - c) < 0.05].mean() for c in cols]))
    between = max(float(printed[np.abs(x - g) < 0.008].mean()) for g in gaps)
    return between / inside if inside > 1 else float("inf")


def geometry(im: Image.Image) -> str:
    """The layout of an image: by its shape, then by where its cards are."""
    ratio = im.height / im.width
    said = f"unknown layout: {im.width}x{im.height} px, height/width {ratio:.3f}"
    shaped = {name: lay for name, lay in LAYOUTS.items() if lay.shape[0] <= ratio <= lay.shape[1]}
    if not shaped:
        raise ValueError(said)
    gaps = {name: print_in_gaps(im, lay) for name, lay in shaped.items()}
    name = min(gaps, key=lambda n: gaps[n])
    if gaps[name] >= EMPTY:
        raise ValueError(f"{said}, and its cards are not where {' or '.join(shaped)} has them")
    return name
