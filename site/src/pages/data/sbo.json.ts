import { fullJson } from "../../lib/downloads";
export const GET = () => new Response(JSON.stringify(fullJson(), null, 1), { headers: { "Content-Type": "application/json; charset=utf-8" } });
