# Contributing

- **A wrong figure:** [open an issue](https://github.com/MoAndTheMonkeys/saudi-box-office/issues) with the week and the film.
- **A change to the code:** open a pull request that says what was wrong and what happens now. `python3 check.py` must pass; [DETAILS.md](docs/DETAILS.md#run-it) says how to run the project.
- **A change to a figure:** it is made by a decision with its reason in `data/decisions.json`, never by editing a file in `data/reports/`.
- **A chart:** it names its unit, says what its bars, lines and marks stand for, and carries a key for its colours (`site/src/components/Key.astro`), in both languages. Headings are near white and data takes its colour from the palette in `base.css`; grey is for what is secondary.
- **A security problem:** write to us as [SECURITY.md](SECURITY.md) says, not in an issue.

By opening a pull request you agree that your change is published under the project's licence, the [GNU Affero General Public License, version 3](LICENSE).
