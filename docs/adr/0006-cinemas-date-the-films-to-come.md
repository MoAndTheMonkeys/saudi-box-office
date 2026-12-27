# Release dates come from the cinemas

The Commission's reports say nothing about a film before it opens. The Coming soon section, added on 26 December 2026, says what opens next, and the unattended run refreshes it. So the site has one kind of fact that no report prints: the date a cinema has announced for a film, with the runtime, rating and trailer it gives.

The dates are those of Muvi and Empire, the two chains whose own lists carry dates. A separate collector, outside this repository, reads those lists every night; `sbo upcoming` reads its store on the same box and writes `data/upcoming.json`. Where the two chains disagree, both dates are shown. A poster is TMDB's, taken only for a film of the same title within a year of the date.

ADR 0001 stands for every figure: revenue, tickets, ranks and totals come from the Commission's reports and nothing else. Nothing else the collector holds is published.

We rejected TMDB's own Saudi dates: on 26 December 2026 it held 5 films to come where the cinemas had 27.

## Consequences

A cinema can move or drop a date, so the page says when the lists were read, and a film leaves it on the day it opens. When a list cannot be read, the last one stays and the reports go on being published.
