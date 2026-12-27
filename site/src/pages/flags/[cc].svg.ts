// The flag of every country in the reports and among the films coming soon, as flag-icons draws it (MIT).
import fs from "node:fs";
import { coming } from "../../lib/coming";
import { reports } from "../../lib/data";
import { knownCountry } from "../../lib/fmt";
export const getStaticPaths = () => [...new Set([...reports.flatMap((r) => r.entries.map((e) => e.country.value)), ...coming.map((f) => f.country).filter(knownCountry)])].filter((cc) => cc != null)
  .map((cc) => ({ params: { cc: cc.toLowerCase() } }));
export const GET = ({ params }: { params: { cc: string } }) => new Response(fs.readFileSync(`node_modules/flag-icons/flags/4x3/${params.cc}.svg`));
