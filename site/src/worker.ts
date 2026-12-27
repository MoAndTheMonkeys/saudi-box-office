// The host's one script. It counts the actions the pages report (client/act.ts, POST /act) in Cloudflare Analytics Engine,
// which keeps them three months, and answers every other request with the site's files. `sbo visits` reads the counts.
// Nothing that identifies a reader is kept: no address, no browser string, no id.
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  ACTIONS: { writeDataPoint(point: { indexes: string[]; blobs: string[] }): void };
}
export const ACTIONS = ["compare", "compare-view", "download", "filter", "language", "share", "sort", "source", "top10", "tour", "trailer"];
const MOST = 300; // characters in one report

export async function point(request: Request) {
  if (request.method !== "POST" || request.headers.get("Origin") !== new URL(request.url).origin) return null;
  const body = await request.text();
  if (body.length > MOST) return null;
  let told: unknown;
  try { told = JSON.parse(body); } catch { return null; }
  const { name, detail, lang } = Object(told) as Record<string, unknown>;
  if (typeof name !== "string" || !ACTIONS.includes(name) || typeof detail !== "string" || (lang !== "en" && lang !== "ar")) return null;
  const { country } = Object((request as Request & { cf?: unknown }).cf) as { country?: string };
  const device = /Mobi/.test(request.headers.get("User-Agent") ?? "") ? "phone" : "desktop";
  return { indexes: [name], blobs: [name, detail.slice(0, 80), lang, country ?? "", device] };
}

export default {
  async fetch(request: Request, env: Env) {
    if (new URL(request.url).pathname !== "/act") return env.ASSETS.fetch(request);
    const told = await point(request);
    if (told) env.ACTIONS.writeDataPoint(told);
    return new Response(null, { status: told ? 204 : 400 });
  },
};
