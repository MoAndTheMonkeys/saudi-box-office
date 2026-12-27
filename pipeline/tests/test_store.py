"""The one way a file is written, and the command line's table of steps."""

import inspect
from importlib import import_module
from pathlib import Path

import pytest
from sbo import __main__ as cli
from sbo import store


def test_a_write_that_fails_part_way_leaves_the_old_file_whole_and_nothing_beside_it(monkeypatch, tmp_path):
    f = tmp_path / "reports" / "2026-12-05.json"
    assert store.save(f, {"state": "published"}) and not store.save(f, {"state": "published"})
    real = Path.write_bytes

    def half_then_fail(self, data):
        real(self, data[: len(data) // 2])
        raise OSError("no space left on device")

    with monkeypatch.context() as m, pytest.raises(OSError):
        m.setattr(Path, "write_bytes", half_then_fail)
        store.save(f, {"state": "published", "entries": list(range(100))})
    assert store.load(f) == {"state": "published"} and list(f.parent.iterdir()) == [f]
    assert store.save(f, {"state": "draft"}) and store.load(f) == {"state": "draft"}
    assert list(f.parent.iterdir()) == [f]


@pytest.mark.parametrize("step", cli.STEPS)
def test_every_step_names_a_function_that_takes_its_arguments(step):
    where, _, arguments = cli.STEPS[step]
    module, function = where.split(".")
    takes = inspect.signature(getattr(import_module(f"sbo.{module}"), function)).parameters
    assert {a.strip("-") for a in arguments} == {n for n in takes if n != "tries"}
