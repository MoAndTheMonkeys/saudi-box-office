#!/bin/bash
# Installs the timers for this checkout: the publishing run and its watch. Needs ~/.config/sbo/config.toml
# (config.example.toml) and ~/.config/sbo/reviewer, which holds SBO_REVIEW_THREAD=<thread id>.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
units="$HOME/.config/systemd/user"
test -s "$HOME/.config/sbo/reviewer"
test -s "$HOME/.config/sbo/config.toml"
mkdir -p "$units"
for unit in sbo-{watch,cycle}.{service,timer}; do
  sed "s#@ROOT@#${here%/ops}#g" "$here/$unit" > "$units/$unit"
done
systemctl --user daemon-reload
systemctl --user enable --now sbo-watch.timer sbo-cycle.timer
systemctl --user restart sbo-watch.timer sbo-cycle.timer
systemctl --user list-timers sbo-watch.timer sbo-cycle.timer --no-pager
