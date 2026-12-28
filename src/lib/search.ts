/** A text as a search reads it, whatever its case and its accents. */
export const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Whether a text holds every word of a search, whatever the case and the accents: built once for a whole list. */
export function searching(query: string): (text: string) => boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return (text) => {
    if (!words.length) return true;
    const read = normalize(text);
    return words.every((word) => read.includes(word));
  };
}
