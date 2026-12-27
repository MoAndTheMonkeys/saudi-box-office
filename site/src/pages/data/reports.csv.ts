import { csv, csvResponse, REPORT_HEAD, reportRows } from "../../lib/downloads";
export const GET = () => csvResponse(csv(REPORT_HEAD, reportRows()));
