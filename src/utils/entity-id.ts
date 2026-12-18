/** Q5 before Q30, by number. Wikidata returns rows in no fixed order, so sorting by id makes the same data give the same result every time. */
export const byEntityId = (a: string, b: string): number => Number(a.slice(1)) - Number(b.slice(1)) || a.localeCompare(b);

/** The ids once each, in a fixed order, so that the same ids always make the same request. */
export const sortedIds = (ids: string[]): string[] => [...new Set(ids)].sort(byEntityId);
