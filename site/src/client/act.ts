// Tells the site's worker (src/worker.ts) that a reader did something: the action's name and a word about it, never who.
export function act(name: string, detail = "") {
  if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return; // the reader's browser asks not to be counted
  navigator.sendBeacon("/act", JSON.stringify({ name, detail, lang: document.documentElement.lang }));
}
