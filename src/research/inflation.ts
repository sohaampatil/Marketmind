import { isInEurostat } from "../data-sources/eurostat";
import type { Figure } from "../data-sources/figure";

/** The two European price indexes rarely differ by more than this. A bigger gap is a real conflict. */
const MOST_POINTS = 3;
/** A smaller gap is only rounding, so the sources confirm each other. */
const SAME_RATE = 0.1;

/**
 * In Europe the IMF often uses the harmonised price index, while the World Bank and the ILO give the national rate.
 * These are two measures and not two opinions, so a national figure leads and the other one becomes a note.
 */
export function separatePriceIndexes(figures: readonly Figure[], country: string): Figure[] {
  if (!isInEurostat(country)) return [...figures];
  const notes = new Map<string, string>();
  for (const { metric, source_id, period, value } of figures) {
    if (metric !== "inflation" || source_id !== "imf") continue;
    const national = figures.filter((other) => other.metric === "inflation" && other.source_id !== "imf" && other.period === period);
    const isOtherIndex = national.length > 0 && national.every((other) => Math.abs(other.value - value) > SAME_RATE && Math.abs(other.value - value) <= MOST_POINTS);
    if (isOtherIndex) {
      notes.set(period, `This is the national rate. The IMF gives ${Number(value.toFixed(2))}% for ${period}, probably because it uses the harmonised European price index.`);
    }
  }
  return figures
    .filter(({ metric, source_id, period }) => !(metric === "inflation" && source_id === "imf" && notes.has(period)))
    .map((figure) => (figure.metric === "inflation" && notes.has(figure.period) ? { ...figure, notes: [...figure.notes, notes.get(figure.period)!] } : figure));
}
