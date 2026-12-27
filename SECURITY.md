# Security

Please report a security problem privately, not in a public issue: on this repository's **Security** tab choose **Report a vulnerability**, or write to moandthemonkeys@gmail.com. Say what you found and how to reproduce it.

The site is static pages and one small worker that counts readers' actions (`site/src/worker.ts`). It has no accounts, no cookies and no forms, and it keeps nothing that identifies a reader.

No key belongs in this repository. The keys of the unattended run live outside it (`ops/config.example.toml`), and its checks on GitHub use none.
