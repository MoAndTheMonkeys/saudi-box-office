"""`sbo gate --base` on this checkout: a base it cannot read stops it, instead of passing with nothing to compare."""

import pytest


@pytest.mark.parametrize(
    "base, codes, says", [("0" * 40, {2}, "no commit"), ("HEAD", {0, 1}, "base HEAD holds")]
)
def test_the_gate_gives_a_verdict_only_on_a_base_that_is_a_commit_here(sbo, base, codes, says):
    code, out, _ = sbo("gate", "--base", base)
    assert code in codes and says in out
