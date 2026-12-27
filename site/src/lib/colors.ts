// One colour per country, wherever a country is drawn as a colour. It belongs to the country, never to its
// place in a chart, so the United States is the same blue in every month and on every page.
// Green is Saudi (the site's one accent). The five were checked together for every pair, including the three
// common kinds of colour blindness, against the panel colour (dataviz validator: all pairs apart, 7 Dec 2026).
export const COUNTRY_COLOR: Record<string, string> = { SA: "#3bd288", US: "#338ced", EG: "#e76624", IN: "#d957b0", JP: "#d9b233" };
export const OTHER_COLOR = "#51606f";
export const countryColor = (code: string) => COUNTRY_COLOR[code] ?? OTHER_COLOR;
