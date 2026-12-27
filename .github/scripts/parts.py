"""The jobs one run of the check needs, as the matrix .github/workflows/check.yml reads: `parts=[...]` on one line.

The site step (the public build, then the built site in browsers) is most of the wait for CI. A pull request that
changes nothing that step reads runs the fast steps alone. One that does also runs the site step in SHARDS jobs at
once, each opening its share of the browser tests. A push to main runs the whole check in one job: nobody waits
for it. A pull request whose changed files cannot be read runs everything.

    python3 .github/scripts/parts.py <event> <target branch>

It runs on the runner's own python3, before any setup: nothing here is newer than Python 3.10.
"""

import json
import subprocess
import sys

SITE_READS = ("site/", "data/", ".github/", "check.py", "check.toml")
SHARDS = 3


def parts(event: str, changed: list[str] | None) -> list[dict[str, object]]:
    """`changed` is the pull request's changed files, or None when they could not be read."""
    if event != "pull_request":
        return [{"name": "all", "args": "", "shard": "", "browsers": True}]
    fast: dict[str, object] = {"name": "fast", "args": "--fast", "shard": "", "browsers": False}
    if changed is not None and not any(name.startswith(SITE_READS) for name in changed):
        return [fast]
    return [fast] + [
        {"name": f"site {i}/{SHARDS}", "args": "--only site", "shard": f"{i}/{SHARDS}", "browsers": True}
        for i in range(1, SHARDS + 1)
    ]


def changed_files(base: str) -> list[str] | None:
    """What the pull request changes: CI checks out its merge with the target branch, so this is that branch to HEAD."""
    done = subprocess.run(
        # a moved file by both its names, and every name as it is
        ["git", "diff", "--no-renames", "--name-only", "-z", f"origin/{base}...HEAD"],
        capture_output=True,
        text=True,
        check=False,
    )
    return done.stdout.split("\0") if done.returncode == 0 else None


if __name__ == "__main__":
    event, base = sys.argv[1], sys.argv[2]
    print("parts=" + json.dumps(parts(event, changed_files(base) if event == "pull_request" else None)))
