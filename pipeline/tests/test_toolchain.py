"""The pins CI runs on: each GitHub action at a commit, so a tag moved upstream cannot change it, and every uv
command on the Python that pipeline/.python-version names, the one the live pipeline runs on (uv reads
the file for this project, and CI's setup-uv asks for the same version). `python3 check.py` is
not a uv command: in CI it runs on the python3 that setup-python installs from the same file. CI runs
the check with -v, so its log holds all the output of a failed step."""

import importlib.util
import re
import subprocess
import sys
import tomllib
from pathlib import Path

PIPELINE = Path(__file__).resolve().parents[1]
WORKFLOWS = PIPELINE.parent / ".github" / "workflows"


def actions(workflows: Path) -> list[str]:
    """The `uses:` line of each step in the workflows of this folder: GitHub runs every file in it that ends .yml
    or .yaml."""
    return [
        line.strip()
        for f in sorted([*workflows.glob("*.yml"), *workflows.glob("*.yaml")])
        for line in f.read_text(encoding="utf-8").splitlines()
        if re.match(r"\s*(- )?uses:", line)
    ]


def loose(uses: list[str]) -> list[str]:
    """The `uses:` lines that name no full commit, or no version beside it."""
    return [
        u
        for u in uses
        if not re.fullmatch(r"(- )?uses: [\w.-]+/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+\b.*", u)
    ]


def test_every_action_ci_runs_is_pinned_to_a_commit_with_its_version_beside_it():
    uses = actions(WORKFLOWS)
    assert uses and loose(uses) == []


def test_a_workflow_saved_as_yaml_is_held_to_the_same_pin(tmp_path):
    (tmp_path / "release.yaml").write_text(
        "jobs:\n  release:\n    steps:\n      - uses: actions/checkout@v7\n", encoding="utf-8"
    )
    assert loose(actions(tmp_path)) == ["- uses: actions/checkout@v7"]


def test_uv_in_ci_and_these_tests_run_the_python_that_python_version_names():
    want = (PIPELINE / ".python-version").read_text(encoding="utf-8").strip()
    asked = re.findall(
        r'^\s*python-version: "([^"]+)"', (WORKFLOWS / "check.yml").read_text(encoding="utf-8"), re.M
    )
    assert asked == [want] and f"{sys.version_info.major}.{sys.version_info.minor}" == want


def test_check_py_in_ci_runs_on_the_python_that_python_version_names():
    steps = re.split(r"^\s*- ", (WORKFLOWS / "check.yml").read_text(encoding="utf-8"), flags=re.M)
    setup = [
        i
        for i, s in enumerate(steps)
        if s.startswith("uses: actions/setup-python@")
        and re.search(r"^\s*python-version-file: pipeline/\.python-version(\s+#.*)?$", s, re.M)
    ]
    check = [i for i, s in enumerate(steps) if s.startswith("run: python3 check.py")]
    assert setup and check and setup[0] < check[0]


def test_ci_prints_all_the_output_of_a_failed_step():
    """Without -v, check.py prints only the last 40 lines of a failed step, and a CI log is all there is to read: a
    failing browser test's assertion sat above those 40 lines."""
    runs = re.findall(
        r"^\s*- run: (python3 check\.py\b[^#\n]*?)\s*(?:#.*)?$",
        (WORKFLOWS / "check.yml").read_text(encoding="utf-8"),
        re.M,
    )
    assert runs and all(run.endswith(" -v") for run in runs)


def ci_parts():
    """The script check.yml asks which jobs a run needs: it is not a package, so it is loaded from its file."""
    spec = importlib.util.spec_from_file_location("ci_parts", WORKFLOWS.parent / "scripts" / "parts.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_a_pull_request_runs_the_site_step_only_when_it_changes_what_that_step_reads():
    """The site step (the public build and the browser tests) is most of the wait for CI. A pull request that
    touches neither the site, the data it shows nor the check itself cannot change its result."""
    parts = ci_parts().parts

    def names(changed):
        return [p["name"] for p in parts("pull_request", changed)]

    assert names(["pipeline/sbo/gate.py", "docs/weekly-run.md", "GLOSSARY.md"]) == ["fast"]
    for reads in (
        "site/src/pages/index.astro",
        "data/reports/2026-12-06.json",
        "check.toml",
        ".github/workflows/check.yml",
    ):
        assert names(["README.md", reads]) == ["fast", "site 1/3", "site 2/3", "site 3/3"], reads
    assert names(None) == ["fast", "site 1/3", "site 2/3", "site 3/3"], (
        "a diff that cannot be read runs everything"
    )


def test_the_parts_of_a_pull_request_are_the_whole_check_and_a_push_to_main_runs_it_in_one_job():
    """Split over jobs, the check is still every step: the fast steps in one job, and the site step in the others,
    each opening its own share of the browser tests. Nobody waits for a push to main, so it stays one job."""
    parts = ci_parts().parts
    fast, *site = parts("pull_request", ["site/src/lib/data.ts"])
    assert (fast["args"], fast["shard"], fast["browsers"]) == ("--fast", "", False)
    assert [(p["args"], p["shard"], p["browsers"]) for p in site] == [
        ("--only site", f"{i}/3", True) for i in (1, 2, 3)
    ]
    assert parts("push", None) == [{"name": "all", "args": "", "shard": "", "browsers": True}]
    steps = tomllib.loads((PIPELINE.parent / "check.toml").read_text(encoding="utf-8"))["step"]
    assert [s["name"] for s in steps if s.get("slow")] == ["site"], (
        "--fast and --only site are the whole check"
    )
    [site_step] = [s["run"] for s in steps if s["name"] == "site"]
    assert site_step.endswith("pnpm test ${SBO_TEST_SHARD:+--shard=$SBO_TEST_SHARD}")


def test_a_file_moved_out_of_the_site_still_runs_the_site_step(tmp_path, monkeypatch):
    def git(*args):
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *args], cwd=tmp_path, check=True)

    git("init", "-q", "-b", "main")
    (tmp_path / "site").mkdir()
    (tmp_path / "site" / "é").write_text("one\n", encoding="utf-8")
    git("add", ".")
    git("commit", "-qm", "one")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    git("mv", "site/é", "moved")
    git("commit", "-qm", "two")
    monkeypatch.chdir(tmp_path)
    assert "site/é" in ci_parts().changed_files("main")
