# Source images stay in private storage, never in git

The report images, crops and raw model reads live in a private Cloudflare R2 bucket, with only a hash manifest in the repo. Git would carry 340 MB and growing into every checkout, and a public repo or site would be republishing the Commission's images before we know that is allowed. The site links to the Commission's own copy, or shows the exact citation when that copy is gone.

**Amended 7 Dec 2026.** Two things changed after this was written, and the rule above stays for everything else.

- **Text reads live in git.** The model reads are text (figures and titles as printed), not images. They are kept in `data/reads/`, because the pull-request checks replay every report offline and cannot reach R2. The images and the crops cut from them stay in private R2.
- **A film's printed poster is the one crop the site shows**. It is a small part of the report image, cut out and resized, never the report itself, and it is shipped with the site's static files.
