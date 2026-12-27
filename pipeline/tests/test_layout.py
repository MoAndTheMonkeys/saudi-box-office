"""Which design a report image is in, and that its ten cards are cut whole. The Commission's images are not in git:
tests/design.py draws a report with cards where a design has them."""

import io

import numpy as np
import pytest
from design import GROUND, STD, WIDE, colour, rank_at, report
from PIL import Image
from sbo import extractor, layout


def pixels(png: bytes) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(png)).convert("RGB"), dtype=int)


@pytest.mark.parametrize("columns, name", [(STD, "std"), (WIDE, "wide2026")], ids=["std", "wide2026"])
def test_two_designs_of_one_shape_are_told_apart_and_every_card_is_cut_whole(columns, name):
    """In December 2026 the Commission spread the five cards over the whole width and kept the image's shape. Cut on
    the older columns, each outer card lost an edge: a title's first letters, a week counter's digit."""
    data = report(columns)
    assert layout.geometry(Image.open(io.BytesIO(data))) == name
    cards = extractor.make_crops(data)["cards"]
    for k, card in enumerate(map(pixels, cards)):
        edges = np.concatenate([card[:, :6], card[:, -6:]], axis=1)
        assert np.abs(edges - GROUND).max() <= 2, (
            f"card {k + 1} is cut through, or holds part of its neighbour"
        )
        posters = {r for r in range(1, 11) if (np.abs(card - colour(r)).max(axis=2) <= 2).any()}
        assert posters == {rank_at(*divmod(k, 5))}


@pytest.mark.parametrize(
    "data",
    [report((0.1, 0.3, 0.5, 0.7, 0.9)), report(())],
    ids=["cards where no known design has them", "no cards"],
)
def test_an_image_whose_cards_fit_no_known_design_is_held_and_never_cut(data):
    with pytest.raises(ValueError, match="unknown layout"):
        extractor.make_crops(data)


def test_an_image_of_an_unknown_shape_is_held():
    with pytest.raises(ValueError, match="unknown layout"):
        layout.geometry(Image.new("RGB", (1000, 1000)))
