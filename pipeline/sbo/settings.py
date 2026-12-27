"""What differs from one installation to the next, kept outside git: where the keys are, who reviews, and where the
cinemas' lists are. ops/config.example.toml explains each line of ~/.config/sbo/config.toml.

    python -m sbo.settings NAME... -- <command>     runs the command with those keys, and no others, in its environment
"""

from __future__ import annotations

import os
import subprocess
import sys
import tomllib
from pathlib import Path
from typing import Any

FILE = Path.home() / ".config" / "sbo" / "config.toml"


def setting(name: str) -> Any:
    path = Path(os.environ.get("SBO_CONFIG", FILE))
    try:
        found = tomllib.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise RuntimeError(f"no settings at {path}: copy ops/config.example.toml there") from None
    if name not in found:
        raise RuntimeError(f"{path} has no {name}: see ops/config.example.toml")
    return found[name]


def with_keys(names: list[str], command: list[str]) -> list[str]:
    """The command as the secrets program runs it, so a key is in no other process, no argument and no log."""
    items = setting("keys")
    if missing := [name for name in names if name not in items]:
        raise RuntimeError(f"no key named {', '.join(missing)} under [keys] in the settings")
    given = [word for name in names for word in ("--env", f"{name}={items[name]}")]
    return [*map(os.path.expanduser, setting("secrets")), *given, "--", *command]


def main(words: list[str]) -> int:
    at = words.index("--") if "--" in words else len(words)
    names, command = words[:at], words[at + 1 :]
    if not names or not command:
        print("usage: python -m sbo.settings NAME... -- <command>", file=sys.stderr)
        return 2
    return subprocess.run(with_keys(names, command)).returncode


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
