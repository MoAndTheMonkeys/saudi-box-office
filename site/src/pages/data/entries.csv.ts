import { csv, csvResponse, ENTRY_HEAD, entryRows } from "../../lib/downloads";
export const GET = () => csvResponse(csv(ENTRY_HEAD, entryRows()));
