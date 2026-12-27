import type { Citation } from "../utils/citations";
import { baseName, commonName } from "../utils/company-name";
import { mentionsName } from "../utils/competition";
import type { Signals } from "./snapshot";

/**
 * How find_competitors judges a candidate: the evidence it holds, its score, its confidence, and whether two candidates
 * are one competitor. Moved unchanged from src/tools/find-competitors.ts, so it can be read and tested on its own.
 */

/** "Lufthansa Cargo" is almost certainly part of Lufthansa, and Samsung Electronics part of Samsung, even where Wikidata does not say so. */
export function sharesName(candidate: string, company: string): boolean {
  const base = baseName(company);
  const name = candidate.toLowerCase();
  return name === base || name.startsWith(`${base} `) || base.startsWith(`${baseName(candidate)} `);
}

export interface Candidate {
  id: string;
  name: string;
  description: string | null;
  /** Names of the categories it shares with the company. */
  shared: string[];
  sharesType: boolean;
  sameService: boolean;
  /** True if it is in the company's country, or in the country that was asked for. */
  sameCountry: boolean;
  /** True if it is based in the same market region as the company, such as Europe for Lufthansa (see utils/regions.ts). */
  sameRegion: boolean;
  /** True if nothing says where it works, which is common for online services. */
  countryUnknown: boolean;
  /** For a company based elsewhere: whether its description names the market, or only says that it works in many countries. */
  reach: "names_market" | "many_countries" | null;
  linkedPages: number;
  /** Its place among the most similar Wikipedia articles, starting at 0. Null if it is not one of them. */
  similarity: number | null;
  /** 1 if one Wikipedia article links to the other, 2 if both do. */
  mentions: number;
  /** Sentences in which Wikipedia says that the two companies compete. */
  stated: { text: string; source: Citation } | null;
  /** What both companies do, in the words of their Wikipedia introductions. */
  sameActivities: string[];
  ownedBy: string | null;
  ownerIds: string[];
  /** True if a country was asked for, and nothing confirms that the company works there. */
  isUnconfirmed: boolean;
}

/** Airtel India and Bharti Airtel, BMW and BMW M, or BT Group and BT Consumer, are one competitor and not two. */
export function isSameCompetitor(a: Candidate, b: Candidate): boolean {
  if (sharesName(a.name, b.name) || sharesName(b.name, a.name)) return true;
  const [nameA, nameB] = [commonName(a.name), commonName(b.name)];
  if (nameA.length > 1 && nameB.length > 1 && (nameA === nameB || nameA.startsWith(`${nameB} `) || nameB.startsWith(`${nameA} `))) return true;
  const owns = (owner: Candidate, owned: Candidate) =>
    owned.ownerIds.includes(owner.id) || (owned.ownedBy !== null && mentionsName(owned.ownedBy, owner.name));
  if (!owns(a, b) && !owns(b, a)) return false;
  const words = new Set(a.name.toLowerCase().split(/[\s-]+/).filter((word) => word.length > 3));
  return b.name.toLowerCase().split(/[\s-]+/).some((word) => words.has(word));
}

/**
 * Similar articles are the best sign, because they cover what companies actually do, but they count for
 * less without a shared category to back them up. How widely known a company is only separates otherwise equal candidates.
 * It is known for every candidate, not only those found by category search, so it favours none of the routes.
 */
export function score({ similarity, shared, sharesType, sameService, sameCountry, sameRegion, linkedPages, mentions, stated, sameActivities }: Candidate): number {
  return (
    (stated ? 10 : 0) +
    Math.min(sameActivities.length, 3) * 1 +
    (similarity === null ? 0 : (shared.length > 0 ? 3 : 2) * (1 - similarity / 60)) +
    Math.min(shared.length, 3) * 0.7 +
    (sharesType ? 1.2 : 0) +
    (sameService ? 1 : 0) +
    mentions +
    (sameCountry ? 0.5 : sameRegion ? REGION_WEIGHT : 0) +
    Math.log10(linkedPages + 1) * PROMINENCE_WEIGHT
  );
}

/** Points for being based in the company's region but not its country: less than the same country's 0.5. */
export const REGION_WEIGHT = 0.3;

/** Points for each tenfold of linked Wikimedia pages. */
export const PROMINENCE_WEIGHT = 0.5;

/** Scores are compared to three decimal places, so that rounding in the last digits can never decide an order. */
export const roundedScore = (candidate: Candidate) => Math.round(score(candidate) * 1000) / 1000;

/** How the list is ordered, as stated in every answer. */
export const RANKING_METHOD =
  "Candidates in the market that meet the evidence rules are ordered by score, highest first; equal scores are ordered by Wikidata id, lowest number first. " +
  "A candidate is in the market if it is in the company's country, its description names the market, Wikipedia says they compete, or, for a company that works in many countries, it is based in the same region, such as Europe, or works in many countries itself; similar companies based in other regions are listed separately in similar_companies_elsewhere. " +
  "Being in the company's country adds 0.5 to the score, and being in its region adds 0.3. With a home region, candidates based in other regions take at most half the places, unless too few from the region qualify; the rest are in further_candidates. " +
  "If at least 3 of them are rated medium or high (and no industry was given), only those are listed. If fewer than 3 are listed, up to 5 with weaker evidence, rated low, follow in the same order. " +
  "A candidate that belongs to the company's own group (its owner, a subsidiary, brand, division or acquisition of it or of its owner), " +
  "found by following ownership up to four levels in Wikidata and Wikipedia, is left out with the chain as the reason, and the next candidate takes its place. " +
  "Only current, best-ranked Wikidata statements count, and a holding of 50% or less (unless Wikidata also states control) is a shareholding: it is shown, but never makes a candidate part of the group. " +
  "An owner or subsidiary statement with no share counts as control only if the owned entry confirms it, by naming the holder as its parent organisation or by being a brand or division; otherwise the candidate is listed with its ownership marked unverified or unclear. " +
  "Every candidate left out for belonging to the company's group is listed in left_out with the reason. " +
  "A candidate that is the same company or brand as one already listed is skipped, and a brand or subsidiary of another candidate is counted once, under its owner, at the owner's own place: what is said about the brand does not raise the owner's rating. " +
  "At most 10 are listed. further_candidates shows the next 10 that met the evidence rules, then, when fewer than 10 are listed, the next ones with weaker evidence, rated low and marked weaker_evidence: true; each group shows first those whose ownership was checked, then the others, marked ownership_checked: false. " +
  "search_details.candidate_counts says how many companies were found, not checked, checked, left out, listed, shown after the list and not shown. Score, to three decimals = " +
  "10 if Wikipedia says they compete + shared activities in their Wikipedia introductions (at most 3) " +
  "+ for a similar Wikipedia article, (3 with a shared Wikidata category, otherwise 2) x (1 - (similar_article_rank - 1) / 60) " +
  "+ 0.7 x shared Wikidata categories (at most 3) + 1.2 if they share a Wikidata type + 1 if the same kind of service " +
  "+ 1 for each direction in which their Wikipedia articles link + 0.5 if in the same country + 0.5 x log10(linked Wikimedia pages + 1). " +
  "similar_article_rank is the entry's place in Wikipedia's own \"more like this\" search order.";

/** The signals behind one entry's score, as shown in the answer and kept for comparison. */
export const signalsOf = (candidate: Candidate): Signals => ({
  score: roundedScore(candidate),
  stated_competitor: candidate.stated !== null,
  similar_article_rank: candidate.similarity === null ? null : candidate.similarity + 1,
  shared_activities: Math.min(candidate.sameActivities.length, 3),
  shared_categories: Math.min(candidate.shared.length, 3),
  same_type: candidate.sharesType,
  same_service: candidate.sameService,
  article_links: candidate.mentions,
  same_country: candidate.sameCountry,
  same_region: candidate.sameRegion,
  linked_pages: candidate.linkedPages,
});

/**
 * Being alike is not enough. Either Wikipedia says that they compete, or they do the same thing and there is
 * a second sign, such as a link between their articles.
 */
export function hasEvidence({ stated, sameActivities, sharesType, sameService, shared, mentions, similarity }: Candidate): boolean {
  if (stated) return true;
  if (sameService && (mentions > 0 || similarity !== null)) return true;
  if (sameActivities.length > 0 && (mentions > 0 || shared.length > 0)) return true;
  if (sameActivities.length > 1 && similarity !== null) return true;
  return (sharesType && (mentions > 0 || similarity !== null)) || (shared.length > 0 && mentions === 2 && similarity !== null);
}

/** Only used when there is hardly anything better to show, and always marked as low confidence. */
export const hasWeakEvidence = ({ shared, mentions, similarity }: Candidate) => shared.length > 0 && (mentions > 0 || similarity !== null);

/** High needs a source that says they compete. Medium needs the same kind of business and a link between the two. */
export const confidence = ({ stated, sameActivities, shared, sharesType, sameService, mentions, similarity, isUnconfirmed }: Candidate) => {
  if (isUnconfirmed) return stated ? "medium" : "low";
  if (stated) return "high";
  const sameBusiness = sameActivities.length > 0 || sharesType || sameService;
  const connected = mentions > 0 || (similarity !== null && shared.length > 0);
  return (sameBusiness && connected) || (shared.length > 0 && mentions === 2 && similarity !== null) ? "medium" : "low";
};
