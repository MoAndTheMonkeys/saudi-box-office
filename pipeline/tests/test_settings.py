"""What stays out of git: the settings, and the way a command gets a key."""

import json
import subprocess
import sys

import pytest
from sbo import settings, store

ECHO = "import json, sys; print(json.dumps(sys.argv[1:]))"


@pytest.fixture
def given(monkeypatch, tmp_path):
    def write(text: str) -> None:
        (tmp_path / "config.toml").write_text(text, encoding="utf-8")

    monkeypatch.setenv("SBO_CONFIG", str(tmp_path / "config.toml"))
    return write


def test_a_command_gets_the_keys_it_names_and_no_other(given):
    given(f"secrets = {json.dumps([sys.executable, '-c', ECHO])}\n[keys]\nA = 'item a'\nB = 'item b'\n")
    said = subprocess.check_output(settings.with_keys(["B"], ["run", "me"]), text=True)
    assert json.loads(said) == ["--env", "B=item b", "--", "run", "me"]


def test_a_missing_file_line_or_key_says_what_to_write(given):
    with pytest.raises(RuntimeError, match=r"config\.example\.toml"):
        settings.setting("cinemas")
    given("secrets = ['x']\n[keys]\n")
    with pytest.raises(RuntimeError, match="has no cinemas"):
        settings.setting("cinemas")
    with pytest.raises(RuntimeError, match="no key named TMDB_KEY"):
        settings.with_keys(["TMDB_KEY"], ["x"])


def test_the_example_names_every_setting_and_key_the_pipeline_asks_for(monkeypatch):
    monkeypatch.setenv("SBO_CONFIG", str(store.ROOT / "ops" / "config.example.toml"))
    for name in ("secrets", "reviewers", "auditors", "cinemas"):
        assert settings.setting(name)
    named = {
        "CLOUDFLARE_API_TOKEN",
        "TMDB_KEY",
        "SBO_ANTHROPIC_KEY_1",
        "SBO_ANTHROPIC_KEY_2",
        "SBO_OPENAI_KEY",
    }
    assert set(settings.setting("keys")) == named
