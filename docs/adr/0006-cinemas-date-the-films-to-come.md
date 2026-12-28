# Release dates come from the cinemas

The Commission's reports say nothing about a film before it opens. The release calendar, which replaced the Coming soon section on 28 December 2026, shows which films open against each other, and the unattended run refreshes it. So the site has one kind of fact that no report prints: the date a cinema has announced for a film, with the runtime, rating and trailer it gives.

The dates are those of Muvi, VOX and Empire, the three chains whose own lists carry dates (VOX since 28 December 2026). `sbo upcoming` takes them from a small database that the installation fills from those public lists (`cinemas` in the settings) and writes `data/upcoming.json`. Where the chains disagree, the first and the last date are shown. A poster is TMDB's, taken only for a film of the same title within a year of the date.

ADR 0001 stands for every figure: revenue, tickets, ranks and totals come from the Commission's reports and nothing else.

We rejected TMDB's own Saudi dates: on 26 December 2026 it held 5 films to come where the cinemas had 27.

## Consequences

A cinema can move or drop a date, so the page says when the lists were read, and a film leaves the lists on the day it opens. From Thursday, when films open, the calendar therefore says how many films are still to open in the running week, and starts at the next week once none is. When a list cannot be read, the last one stays and the reports go on being published; a film dated before the end of the newest report is then left out.
