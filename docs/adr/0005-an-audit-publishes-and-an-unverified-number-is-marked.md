# An independent audit publishes a report; an unverified number is shown with a red mark

A report is published when it is complete and an independent model, one that never saw our two reads, has transcribed each of its images from the same crops (`data/audits/`). Where that auditor differs from what we read, the value gets an `audit` flag. An open flag of any kind no longer holds a report back: the number is published as not verified, and the site puts a red mark beside it with a short reason (7 December 2026). The first plan was that a person approves every flagged report; it was replaced because the site must keep updating in a week nobody looks.

What still holds a report back: a missing or incomplete read, a value with no reading at all, an image no auditor has transcribed, an earlier report that is still a draft, and an image that fits no report week. A published value still changes only through a correction entry, including when a review settles an unverified number at another value.

We rejected "the majority of three readings wins" as an automatic rule: three models can share a mistake on a misprinted card, and a flag settled by counting votes would lose its reason. A reviewer (the unattended one, or a person) settles a flag by looking at the crop and writing the reason in `data/decisions.json`.

**Added 15 December 2026.** An unusual price is not a transcription failure. The SAR 25–90 screen may send a confirmed, isolated pair to internal review using the market comparison in `docs/rules.md`. This queue is separate from public open checks. Only an explicit review with a reason in both languages gives the pair a grey ring. Conflicting evidence and extreme prices keep the public warning.
