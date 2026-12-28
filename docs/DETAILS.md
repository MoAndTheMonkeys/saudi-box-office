# Saudi Box Office: the details

The code and data behind **[sbo.moandthemonkeys.com](https://sbo.moandthemonkeys.com)**, a free site in Arabic and English that turns the Saudi Film Commission's weekly box office reports into figures and charts you can search, compare and trace back to the report they came from.

SBO is independent. It is not run or endorsed by the Saudi Film Commission.

## How a figure gets to the site

1. A timer looks at the Commission's two box office pages every 20 minutes and downloads each new report image.
2. Two AI models, normally from two companies, transcribe the image separately. A third transcribes it without seeing their answers.
3. Plain code compares the transcriptions, checks the arithmetic within the report and against the weeks before it ([the rules](rules.md)), and flags what does not fit.
4. A reviewer looks at each flag and records a decision with its reason. What stays in doubt is published with a red mark.
5. The whole check runs, the site is built and deployed, and the live files are compared with the tested ones.

Every transcription, decision and correction is in `data/`, so anyone can replay a figure: `cd pipeline && uv run python -m sbo reconcile --check` rebuilds every report from them.

| Folder or file | What it holds |
|---|---|
| `pipeline/` | The steps above, in Python: `uv run python -m sbo --help` from this folder |
| `data/` | The dataset: sources, transcriptions, decisions, and the reports and films the site reads |
| `site/` | The Astro site and its tests |
| `ops/` | The timers, their installer and the settings one installation needs |
| `docs/` | The [rules](rules.md), the [runbook](weekly-run.md) of the unattended run, and the lasting [decisions](adr) |
| `GLOSSARY.md` | The words the project uses, in both languages |
| `.claude/skills/verify-sbo/` | A driver that builds the site and opens it in real browsers |

## Run it

You need Python 3.12 or newer, [uv](https://docs.astral.sh/uv/), Node 24, pnpm 12 and Google Chrome, on Linux or macOS.

```sh
cd pipeline && uv sync
cd ../site && pnpm install && pnpm exec playwright install chromium webkit firefox
cd .. && python3 check.py --fast       # everything but the site's build and browser tests
python3 check.py                       # everything, as the project's own checks run it
cd site && pnpm build && node scripts/serve.mjs 4321
```

No key is needed for any of that. The Commission's report images are not in the repository ([ADR 0003](adr/0003-source-images-stay-private-and-out-of-git.md)), and neither are the posters cut or copied from elsewhere: a site you build shows a title card in place of most posters.

Running the pipeline on new reports needs your own keys and machine: `docs/weekly-run.md`, "Installation".

## Help

- **A figure looks wrong:** open an issue with the week and the film, or write to moandthemonkeys@gmail.com. Every change to a published figure is logged.
- **A change to the code:** see [CONTRIBUTING.md](../CONTRIBUTING.md).
- **A security problem:** see [SECURITY.md](../SECURITY.md).

## Licence

The code is under the [GNU Affero General Public License, version 3](../LICENSE). You may use, change and sell it. If you share a changed version, or run one as an online service, you publish your changes under the same licence. It does not cover:

- **The figures.** They are the Saudi Film Commission's, transcribed. SBO offers its transcription under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **English titles from [elCinema.com](https://elcinema.com)** (`title_sources` in `data/decisions.json` names each one): non-commercial use only, with full credit to elCinema.com.
- **The films to come** (`data/upcoming.json`): their dates, running times and ratings are from the public listings of Muvi, VOX and Empire cinemas, and are theirs.
- **TMDB.** `data/` holds links to posters and film numbers from TMDB, under [TMDB's terms](https://www.themoviedb.org/api-terms-of-use). This project uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB. The TMDB logo is TMDB's.
- **The SBO name and logo**, and "Mo and the Monkeys". Please give a site of your own a name of its own.
- **Film titles, posters and trailers**, which belong to their owners.
- **The site's font and flags.** [IBM Plex](https://github.com/IBM/plex) is under the SIL Open Font License 1.1, and [flag-icons](https://github.com/lipis/flag-icons) under the MIT licence.
