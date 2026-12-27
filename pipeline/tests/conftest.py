"""Fixtures for every test in this folder."""

import sys

import pytest
from sbo import __main__ as cli
from sbo import audit, spend, store


@pytest.fixture(autouse=True)
def own_ledger(monkeypatch, tmp_path):
    """Every test keeps the spend ledger in a folder of its own: none reads or writes the box's store/spend/."""
    monkeypatch.setattr(spend, "LEDGER", tmp_path / "spend")


@pytest.fixture
def box(monkeypatch, tmp_path):
    """A box with nothing on it yet: its data/ and store/ are in a temporary folder."""
    monkeypatch.setattr(store, "DATA", tmp_path / "data")
    monkeypatch.setattr(store, "STORE", tmp_path / "store")
    monkeypatch.setattr(store, "IMAGES", tmp_path / "store" / "sources")
    monkeypatch.setattr(audit, "AUDIT", tmp_path / "store" / "audit")
    return tmp_path


@pytest.fixture
def sbo(monkeypatch, capsys):
    """The command line, as the run and the runbook call it: (exit code, stdout, stderr)."""

    def call(*words: str) -> tuple[int, str, str]:
        monkeypatch.setattr(sys, "argv", ["sbo", *words])
        capsys.readouterr()
        code = cli.main()
        return code, *capsys.readouterr()

    return call
