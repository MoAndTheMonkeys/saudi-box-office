// Small shared pieces of markup-facing logic.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Lang } from "./fmt";

export const href = (lang: Lang, p = "") => `/${lang}/${p}`.replace(/\/+$/, "/");
/** The address of a script in public/. It changes when the script does, so a browser never runs an old copy against new markup. */
export const asset = (file: string) => `/${file}?v=${crypto.createHash("sha1").update(fs.readFileSync(path.resolve(process.cwd(), "public", file))).digest("hex").slice(0, 8)}`;
/** The Commission's publications page. It lists the Commission's yearly and half-year box office reports, which give
 *  Saudi films' totals through the end of the report's year or half-year; the site links to them and takes none of
 *  their figures (docs/adr/0001). */
export const publications = (lang: Lang) => `https://film.moc.gov.sa/${lang === "ar" ? "" : "en/"}Publications`;
/** The id of a page's next reason box (`Astro.locals`), so each is its own on the page. */
export const boxId = (page: App.Locals) => `why${(page.boxes = (page.boxes ?? 0) + 1)}`;
