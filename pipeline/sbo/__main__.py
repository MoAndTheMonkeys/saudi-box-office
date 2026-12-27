"""Command line: python -m sbo <step>. Run from pipeline/ with `uv run`."""

import argparse
import sys
from importlib import import_module
from typing import Any


def name_and_model(text: str) -> list[str]:
    if "=" not in text:
        raise argparse.ArgumentTypeError("takes NAME=MODEL, such as claude=claude-fable-5-2")
    return text.split("=", 1)


# step: (the function that runs it and gives the exit code, what it does, {argument: its argparse options}). Its module
# is loaded when the step runs, so `watch` and `gate` start without the image and model libraries.
STEPS: dict[str, tuple[str, str, dict[str, dict[str, Any]]]] = {
    "fetch": (
        "fetcher.run",
        "download new report images from the Commission's pages; exit 3 when the only failures are listed images "
        "that will not download (the rest is saved), 1 when a page or R2 failed",
        {},
    ),
    "extract": (
        "extractor.run",
        "read every source that lacks a read",
        {"--workers": dict(type=int, default=3), "--only": dict(nargs="*", help="hash prefixes")},
    ),
    "reconcile": (
        "reconciler.run",
        "rebuild the reports and films from the reads and decisions",
        {
            "--check": dict(action="store_true", help="fail if the files in git differ from the rebuild"),
            "--publish": dict(
                help="publish the ready reports up to this week-ending date, or 'all', oldest first"
            ),
        },
    ),
    "gate": (
        "gate.run",
        "may this state be merged? compares with the reports at a git ref",
        {"--base": dict(default="origin/main")},
    ),
    "posters": (
        "posters.run",
        "find one poster per film: elCinema, then TMDB, then the printed one",
        {
            "--only": dict(nargs="*", help="film ids"),
            "--refresh": dict(action="store_true", help="look again"),
        },
    ),
    "upcoming": (
        "upcoming.run",
        "the films Muvi and Empire have dated, from the collector's nightly lists, with TMDB's posters",
        {},
    ),
    "audit-pack": (
        "audit.run_pack",
        "cut the crops an independent checker transcribes (store/audit/)",
        {"--only": dict(nargs="*", help="week-ending dates")},
    ),
    "audit-todo": (
        "audit.run_todo",
        "list the crop folders no auditor (or not this auditor) has transcribed yet, cutting the crops if needed",
        {
            "--auditor": dict(help="an auditor's name, such as gemini or grok"),
            "--model": dict(
                help="the auditor's model, such as claude-fable-5-2: an image it made a read of is left out, since "
                "audit-take refuses that transcription, and named on stderr"
            ),
        },
    ),
    "audit-take": (
        "audit.run_take",
        "bring the auditors' finished transcriptions into data/audits/, where reconcile compares them",
        {
            "--model": dict(
                nargs="*",
                default=[],
                metavar="NAME=MODEL",
                type=name_and_model,
                help="the model that served each auditor's transcription, as its delegate reported it: required for "
                "every auditor with a new transcription, and refused for an image whose reads that model made",
            )
        },
    ),
    "decide": (
        "decide.run",
        "record a review decision in data/decisions.json (then run reconcile)",
        {
            "kind": dict(choices=["set", "accept", "identity"]),
            "key": dict(
                help="set: <week end>/<path>; accept: <week end>/<rule>/<path>; identity: <week end>/<rank>"
            ),
            "value": dict(
                nargs="?",
                help="set: the value as the report would print it; identity: existing, new_run or new_film",
            ),
            "--reason": dict(required=True),
            "--public": dict(
                nargs=2,
                metavar=("EN", "AR"),
                help="set, accept: the public explanation in both languages, without reviewer or model names",
            ),
            "--film": dict(help="identity: the known film's id"),
            "--source": dict(
                help="set: the source to read the value from, when `decide set` would pick another"
            ),
            "--by": dict(default="agent", help="who looked at the crop"),
        },
    ),
    "titles": (
        "titles.run",
        "find a Latin title on elCinema for each film printed only in Arabic (then run reconcile)",
        {},
    ),
    "visits": (
        "visits.run",
        "what readers did on the site in the last seven days: pages, countries, devices, sites they came from, actions",
        {"--days": dict(type=int, default=7)},
    ),
    "watch": (
        "watch.run",
        "is the unattended run keeping the site up to date? one line per fault, exit 1 if any",
        {
            "--now": dict(
                help="judge as if it were this moment (2026-12-10T10:00:00Z), nothing having run until then"
            )
        },
    ),
}


def main() -> int:
    parser = argparse.ArgumentParser(prog="sbo")
    steps = parser.add_subparsers(dest="step", required=True)
    for name, (_, does, arguments) in STEPS.items():
        step = steps.add_parser(name, help=does)
        for argument, options in arguments.items():
            step.add_argument(argument, **options)
    given = vars(parser.parse_args())
    module, function = STEPS[given.pop("step")][0].split(".")
    return getattr(import_module(f"sbo.{module}"), function)(**given)


if __name__ == "__main__":
    sys.exit(main())
