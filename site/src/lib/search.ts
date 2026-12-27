/** A title as a search compares it: "احلام" finds "أحلام", "حدوته" finds "حدوتة". NFKD splits a letter from its marks (أ is ا
 *  and a hamza, é is e and an accent); the marks, the vowel signs and the stretch then go, and the two pairs a phone
 *  keyboard swaps are made one: ة and ه, ى and ي. */
export const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\p{M}ـء]/gu, "")
  .replace(/[ٱ-ٳٵ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
