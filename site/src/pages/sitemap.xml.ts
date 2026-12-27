import type { APIRoute } from "astro";
import { films, includesDrafts, reports } from "../lib/data";
import { LANGS } from "../lib/fmt";
import { href } from "../lib/ui";

export const GET: APIRoute = ({ site }) => {
  const paths = [
    "", "compare/", "films/", "saudi-films/", "coming/", "trends/", "faq/",
    ...reports.map((r) => `week/${r.end_date}/`),
    ...films.map((f) => `film/${f.id}/`),
  ];
  const pages = includesDrafts ? [] : ["/", ...LANGS.flatMap((lang) => paths.map((p) => href(lang, p)))];
  const urls = pages.map((p) => `  <url><loc>${new URL(p, site).href}</loc></url>`).join("\n");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
