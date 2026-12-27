import { csv, csvResponse, FILM_HEAD, filmRows } from "../../lib/downloads";
export const GET = () => csvResponse(csv(FILM_HEAD, filmRows()));
