// One colour per country, wherever a country is drawn as a colour. It belongs to the country, never to its place in a
// chart, so the United States is the same blue in every month and on every page. Saudi Arabia has the site's own green.
// base.css gives each its value in every colourway.
export const COUNTRY_COLOR: Record<string, string> = { SA: "var(--accent)", US: "var(--us)", EG: "var(--eg)", IN: "var(--in)", JP: "var(--jp)" };
export const OTHER_COLOR = "var(--other)";
export const countryColor = (code: string) => COUNTRY_COLOR[code] ?? OTHER_COLOR;
