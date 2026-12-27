"""docs/weekly-run.md is followed word for word by an unattended reviewer: what it says must be what the code does."""

import json
import re
import subprocess
from pathlib import Path

import pytest
from sbo import audit, store, watch
from world import WEEK, World, read

RUNBOOK = (store.ROOT / "docs" / "weekly-run.md").read_text(encoding="utf-8")


def paragraph(start: str) -> str:
    return next(p for p in RUNBOOK.split("\n\n") if p.startswith(start))


def resume_table() -> list[list[str]]:
    """Step 0's table: [the words of the FAULT: line, what to do]."""
    rows = RUNBOOK.split("| The `FAULT:` line says |")[1].split("\n\n")[0].splitlines()[2:]
    return [row.split("|")[1:3] for row in rows]


def test_every_fault_the_table_names_is_one_the_watch_can_print():
    words = [w for says, _ in resume_table() for w in re.findall(r"`([^`]+)`", says)]
    printed = Path(watch.__file__).read_text(encoding="utf-8")
    assert len(words) >= 8 and [w for w in words if w not in printed] == []


def test_every_row_of_the_table_goes_through_the_fetch():
    """Only step 1's fetch stamps the day's check of the pages: a run resumed past it leaves the day unchecked."""
    for says, then in resume_table():
        steps = re.findall(r"step (\d)", then.lower())
        assert "1" in steps and ("2" not in steps or steps.index("1") < steps.index("2")), says


def test_the_run_reads_the_watch_before_it_pulls():
    """The watch ages uncommitted work by its files' modification times, and `git pull --autostash` renews them."""
    assert RUNBOOK.index("sbo watch") < RUNBOOK.index("git pull")


@pytest.mark.parametrize(
    "start, says, never",
    [
        ("If it reports `0 new sources`", ["`held 0`", "`reports N (N published)`"], None),
        # a held source keeps every new week back; a week with no audit, only itself and the later ones
        ("The reads go to the project's own keys", ["in step 6 skip the publish and the deploy"], None),
        ("Never audit with a model", ["through step 6 as written"], "skip the publish"),
        ("`audit-take` refuses", ["through step 6 as written"], "skip the publish"),
        ("`reconcile --publish all` publishes", ["fingerprint"], None),
    ],
)
def test_what_a_step_sends_the_run_to_do(start, says, never):
    assert all(words in paragraph(start) for words in says) and (
        never is None or never not in paragraph(start)
    )
    assert "draft" in RUNBOOK.split("## 7. Tell the maintainer")[1].split("\n## ")[0]


def test_a_command_that_writes_into_an_ignored_folder_makes_it_first():
    """The shell opens a redirect's file before the command runs, and a fresh clone holds none of these folders."""

    def ignored(path: str) -> bool:  # the commands run from pipeline/
        found = subprocess.run(["git", "check-ignore", "-q", path], cwd=store.ROOT / "pipeline")
        assert found.returncode in (0, 1), f"git check-ignore gave no answer on {path}"
        return found.returncode == 0

    lines = [ln for b in re.findall(r"^```\n(.*?)^```", RUNBOOK, re.M | re.S) for ln in b.splitlines()]
    into = [(ln, m) for ln in lines for m in re.finditer(r"(?:^|\s)>>?\s*([^\s&|;]+)", ln)]
    assert "../store/audit/todo.txt" in {m[1] for _, m in into}
    for ln, m in into:
        assert not ignored(m[1]) or f"mkdir -p {m[1].rsplit('/', 1)[0]} && " in ln[: m.start()], ln


def test_a_transcription_with_no_model_is_deleted_or_a_later_morning_takes_it(box):
    """With no batch on record `take` brings in every file it finds under that morning's model, so the runbook's own
    command removes one whose model is not known. It is run here as the runbook runs it, from pipeline/."""
    World(read(WEEK)).write(store.DATA)
    (sid,) = (sha[:12] for sha in store.manifest())
    left = audit.AUDIT / WEEK / sid / "audit-read.claude.json"
    store.write(left, json.dumps(read(WEEK)).encode())
    rule = next(p for p in RUNBOOK.split("\n\n") if "If `executedModel` is null" in p)
    rm = re.search(r"`(rm -f [^`]+)`", rule)
    assert "through step 6 as written" in rule and rm
    (box / "pipeline").mkdir()
    subprocess.run(["bash", "-c", rm[1]], cwd=box / "pipeline", check=True)
    assert not left.exists() and audit.take("2026-12-13", {"claude": "claude-fable-5-2"}) == (0, [])
