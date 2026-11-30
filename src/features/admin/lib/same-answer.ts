/**
 * The question editor's "Same answer in English and Tagalog" box. Ticked, an
 * answer row shows one input whose text is written to both languages; clear,
 * it shows an English and a Tagalog input side by side. The ticked state is
 * never saved — it is read back from the text whenever the editor opens.
 */

/** A row reads as "same" when both languages hold the same non-empty text (ignoring surrounding spaces). */
export function isSameAnswer(en: string, tl: string): boolean {
  const e = en.trim();
  return e !== '' && e === tl.trim();
}

/** One flag per row of two index-paired lists (the shorter list's missing rows count as empty). */
export function sameFlags(en: string[], tl: string[]): boolean[] {
  return Array.from({ length: Math.max(en.length, tl.length) }, (_, i) => isSameAnswer(en[i] ?? '', tl[i] ?? ''));
}

/**
 * The single value a row keeps when the box is ticked: the English text when
 * it has any, otherwise the Tagalog text. English wins a conflict because it
 * is the left-hand column, where the single input then appears, so the text
 * the teacher was looking at in that spot stays put.
 */
export function mergedAnswer(en: string, tl: string): string {
  return en.trim() ? en : tl;
}

/** The row's text in both languages after ticking or clearing the box. */
export function toggleSameAnswer(
  checked: boolean,
  en: string,
  tl: string,
): { en: string; tl: string } {
  // Clearing keeps both fields as they are (they already hold the same text),
  // so the teacher edits the translation from a copy rather than from blank.
  if (!checked) return { en, tl };
  const value = mergedAnswer(en, tl);
  return { en: value, tl: value };
}

/** Replaces flag `i`. */
export const setFlag = (flags: boolean[], i: number, value: boolean): boolean[] =>
  flags.map((f, idx) => (idx === i ? value : f));

/** Drops flag `i`, matching a removed row. */
export const removeFlag = (flags: boolean[], i: number): boolean[] => flags.filter((_, idx) => idx !== i);
