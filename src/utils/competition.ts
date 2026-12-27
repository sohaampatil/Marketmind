import { baseName } from "./company-name";

/**
 * Reads what Wikipedia says about companies, using fixed rules. Text from outside is only searched
 * and quoted here. It is never followed as an instruction.
 */

const COMPETES = /\b(compet(?:e|es|ed|ing|itors?|ition)|rivals?|rivalry)\b/i;
/** "Competition" is also the name of a law and of the bodies that enforce it. */
const COMPETITION_LAW =
  /\b(competition (?:commission|act|and markets|law|laws|authority|bureau|regulator|regulators|watchdog|policy|tribunal|concerns)|anti-?competitive|antitrust|anti-trust)\b/i;

export const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+(?=\p{Lu})|\n+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);


/** Pure results kept for reuse: the same texts and names are checked many times while looking for competitors. */
function remember<T>(store: Map<string, T>, key: string, make: () => T, max = 500): T {
  const known = store.get(key);
  if (known !== undefined) return known;
  if (store.size >= max) store.delete(store.keys().next().value!);
  const value = make();
  store.set(key, value);
  return value;
}
const shortNames = new Map<string, string | null>();
const LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u;

/** The character just before this position, reading a character made of two code units as one. */
const before = (text: string, at: number): string => {
  const low = text.charCodeAt(at - 1);
  return at >= 2 && low >= 0xdc00 && low <= 0xdfff ? text.slice(at - 2, at) : text.slice(at - 1, at);
};
const after = (text: string, at: number): string => {
  const point = text.codePointAt(at);
  return point === undefined ? "" : String.fromCodePoint(point);
};

/**
 * Matches a whole name with its capital letters, so that "Target" is not found in "target".
 * A plain search is used, because building a pattern for each new name took about 1.3 ms, and an answer checks hundreds.
 */
export function mentionsName(text: string, name: string): boolean {
  const short = remember(shortNames, name, () => {
    const trimmed = name.replace(/,? (?:Inc|Ltd|Limited|Corporation|Company|Group|Holdings|plc|LLC|AG|SE)\.?$/i, "").trim();
    return trimmed.length < 3 ? null : trimmed;
  });
  if (short === null) return false;
  for (let at = text.indexOf(short); at !== -1; at = text.indexOf(short, at + 1)) {
    if (!LETTER_OR_DIGIT.test(before(text, at)) && !LETTER_OR_DIGIT.test(after(text, at + short.length))) return true;
  }
  return false;
}

/** Keeps only the sentences about competing in business. */
export const competitionSentences = (text: string): string[] =>
  sentences(text).filter((sentence) => COMPETES.test(sentence) && !COMPETITION_LAW.test(sentence) && sentence.length < 600);

/** One name, such as "Mercedes-Benz", "Dunnes Stores" or "Marks & Spencer". */
const NAME = /(?:\p{Ll}?\p{Lu}|\d+-\p{Lu})[\p{L}\p{N}+'’.-]*(?: (?:(?:& |of )?\p{Lu}[\p{L}\p{N}+'’.-]*|\d+))*/u.source;
const NAMES = `${NAME}(?:(?:, (?:and |or )?| and | or | & )(?:the )?${NAME})*`;
/** A few plain words before the names, such as "lower-priced fast-food chains, including". */
const LEAD = /(?:[\p{Ll}-]+ ){0,4}?(?:[\p{Ll}-]+,? (?:such as|like|including) )?/u.source;
/** Each pattern needs the names right next to the words about competing, because a name elsewhere may be there for another reason. */
const RIVAL_PATTERNS = [
  `\\b[Cc]ompet(?:e|es|ed|ing)(?: [\\p{Ll}-]+){0,2}? (?:with|against) ${LEAD}(${NAMES})`,
  `\\b[Cc]ompeting (?:[\\p{Ll}-]+,? ){1,3}(?:such as|like|including) (${NAMES})`,
  `\\b(?:[Cc]ompetition|[Rr]ivalry)(?: [\\p{Ll}-]+)? (?:with|from|against|between) ${LEAD}(${NAMES})`,
  `\\b(?:[Cc]ompetitors?|[Rr]ivals?)(?:,|:)? (?:(?:such as|like|including|includes?|is|are|were|was) )?(?:[\\p{Ll}-]+ ){0,2}?(${NAMES})`,
  `(${NAMES}),? and other (?:[\\p{L}-]+ ){0,2}?(?:competitors|rivals)\\b`,
].map((pattern) => new RegExp(pattern, "gu"));
/**
 * The last pattern starts with a name, so it is tried at every capital letter, which is slow on long texts.
 * It can only match where these words appear, so other sentences skip it. The result is the same.
 */
const NEEDS: (string | null)[] = [null, null, null, null, " and other "];
/**
 * A rival that was bought is now part of the same company. A "rival firm" that a company hired, such as an advertising
 * agency, is a rival of its old supplier, not of the company.
 */
const NOT_RIVALS_NOW = /\b((?:acquired|bought|purchased|merged with) (?:[\p{L}'’]+ ){0,4}(?:competitor|rival)s?|(?:hired|hires|hiring|retained|appointed) (?:[\p{L}'’]+ ){0,2}(?:competitor|rival)s?|no longer|gave up|giving up|former|one-time|then-|(?:does|do|did) not (?:\p{Ll}+ )?compete)\b/iu;

const rivalsByText = new Map<string, ReadonlyMap<string, string>>();

/** The companies that a text names as competitors, with the sentence that says so. The result must not be changed. */
export const namedRivals = (text: string): ReadonlyMap<string, string> => remember(rivalsByText, text, () => findRivals(text), 200);

function findRivals(text: string): Map<string, string> {
  const rivals = new Map<string, string>();
  for (const sentence of competitionSentences(text)) {
    if (NOT_RIVALS_NOW.test(sentence)) continue;
    for (const [index, pattern] of RIVAL_PATTERNS.entries()) {
      const needed = NEEDS[index];
      if (needed && !sentence.includes(needed)) continue;
      for (const match of sentence.matchAll(pattern)) {
        for (const part of match[1]!.split(/, (?:and |or )?| and | or /)) {
          const name = part.replace(/[.'’]+$/, "").trim();
          if (name.length >= 2 && !rivals.has(name)) rivals.set(name, sentence);
        }
      }
    }
  }
  return rivals;
}

/**
 * A headline in a list of references, such as `(September 28, 2017). "Robocar Startup Drive.ai Gets Backing From Uber
 * Rival Grab". Forbes.` It reports what a publication wrote, often about other companies, so it is not the article
 * saying who competes. A search snippet can also start inside such a headline, with its opening quote cut off.
 */
const REFERENCE_TITLES = [
  /\d{4}\s*\)\s*\.?\s*"[^"]*"?/gu,
  /"[^"]{3,300}"\s*\.\s*(?=\p{Lu}[\p{L}\p{N}&'’. -]{1,60}\.)/gu,
  /^[^"]{0,300}"\s*\.\s*(?=\p{Lu}[\p{L}\p{N}&'’. -]{1,60}\.)/u,
];
export const withoutReferences = (text: string): string =>
  REFERENCE_TITLES.reduce((rest, pattern) => rest.replace(pattern, " . "), text);

/** "Uber rival Grab" and "Uber's rivals Grab and Gojek": the name before the word "rival" is whose rival it is. */
const RIVAL_OF = /(\p{Lu}[\p{L}\p{N}.&-]*)(?:['’]s)? (?:main |chief |closest |biggest |largest )?[Rr]ivals?,? (?:the )?$/u;
/** Words that can start a sentence before "rival" without naming whose rival it is. */
const NOT_A_HOLDER = new Set(["its", "their", "the", "a", "an", "his", "her", "main", "chief", "key", "major", "biggest", "largest", "closest", "local", "fellow", "former", "longtime"]);

/**
 * Checks if these words, from an article about one company, say that it competes with another. "Walmart uses these robots
 * to compete with Amazon" comes from an article about a robot maker, so the same sentence has to
 * name the company itself to be "clear". If both are in the list of rivals, they are rivals of somebody else.
 */
export function saysItCompetes(text: string, subject: string, other: string): "clear" | "likely" | null {
  const words = withoutReferences(text);
  const rivals = namedRivals(words);
  const found = [...rivals].find(([name]) => name === other || mentionsName(name, other));
  if (!found || [...rivals.keys()].some((name) => mentionsName(name, subject))) return null;
  const [name, sentence] = found;
  // "Uber rival Grab" says that Grab is Uber's rival, not that it is the rival of the article's subject.
  const holder = RIVAL_OF.exec(sentence.slice(0, Math.max(0, sentence.indexOf(name))))?.[1];
  if (holder && !NOT_A_HOLDER.has(holder.toLowerCase()) && !mentionsName(holder, subject)) return null;
  if (mentionsName(sentence, subject) || /\b(?:its|alongside) (?:\p{Ll}+ )?competitors?\b/u.test(sentence)) return "clear";
  return mentionsName(words, subject) ? "likely" : null;
}

/** Words that say nothing about what a company sells. They also end a phrase. */
const EMPTY_WORDS = new Set(
  (
    "a an and or the of in on at to for from by with as is are was were be been its it that which who whose this these those their also other " +
    "than more most over under into across through between including such via both each all one two three first second many several various " +
    "company companies corporation conglomerate multinational international global worldwide business businesses firm group brand brands subsidiary " +
    "holding parent entity enterprise headquartered based founded established incorporated launched owned operated operates operating operate owns " +
    "known called named formerly currently largest biggest leading major large small new public private publicly traded listed independent " +
    "provides provider offers offering sells selling makes making designs develops produces manufactures serves primarily mainly specializes " +
    "country countries city cities state region area world market markets customers users people employees million billion year years " +
    "services service products product solutions platform platforms number revenue share shares stock " +
    // Membership, rank and traffic say how a company stands, not what it does: "founding member" of an alliance is
    // shared by partners, and "passengers carried" by every airline.
    "member members founding founder alliance alliances partner partners carried flown handled ranked ranking busiest oldest"
  ).split(" "),
);

/** "second-largest" or "third-busiest": a rank, not an activity. */
const RANK_WORD = /-(?:largest|biggest|oldest|busiest|smallest|ranked)$/;

/**
 * What a phrase means, for comparing two companies' activities: each word cut to its first six letters, so that
 * "automobile manufacturing" and "automotive manufacturer" are the same activity. Each part of a joined word is cut on
 * its own, so "quick-commerce" and "quick-service" stay apart.
 */
export const activityKey = (phrase: string): string => phrase.replace(/\p{L}+/gu, (word) => word.slice(0, 6));

/** The phrases in `theirs` that name one of the activities in `own`, in `theirs`'s words. */
export function sharedActivities(theirs: Iterable<string>, own: Iterable<string>): string[] {
  const keys = new Set([...own].map(activityKey));
  return [...theirs].filter((activity) => keys.has(activityKey(activity)));
}

/** Two-word phrases for what a company does, such as "food delivery", and joined words such as "quick-commerce". */
export function activities(text: string): Set<string> {
  const found = new Set<string>();
  let previous: string | null = null;
  for (const [token] of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*|[.,;:()]/gu)) {
    const word = token.length > 4 ? token.replace(/(?<!s)s$/, "") : token;
    // Words with a capital are names. Punctuation and empty words end a phrase.
    if (!/^\p{Ll}{2}/u.test(token) || (word.length > 5 && word.endsWith("ly") && word !== "supply") || EMPTY_WORDS.has(token) || EMPTY_WORDS.has(word) || RANK_WORD.test(word)) {
      previous = null;
      continue;
    }
    if (/^\p{L}{3,}-\p{L}{4,}$/u.test(word) && !/-(based|owned|founded|known|listed|largest|led|term|time|known)$/.test(word)) found.add(word);
    if (previous) found.add(`${previous} ${word}`);
    previous = word;
  }
  // "online food ordering and delivery" means food ordering and food delivery.
  for (const match of text.matchAll(/\b(\p{Ll}+) \p{Ll}+ and (\p{Ll}+)/gu)) {
    if (!EMPTY_WORDS.has(match[1]!) && !EMPTY_WORDS.has(match[2]!)) found.add(`${match[1]} ${match[2]}`);
  }
  return found;
}

/** The names after "owned by" or "a subsidiary of", if the text says so. */
export function ownerText(text: string): string | null {
  const owner = /\b(?:owned by|subsidiary of|operated by|division of|part of(?: the)?)\s+(?:the\s+)?([^.,;()]{3,80})/.exec(text)?.[1]?.replace(/ (?:since|that|which|who|with|after|until|producing|and operate[sd]?|and managed|through)\b.*$/, "").trim();
  return owner && !/\b(suite|industry|family)$/.test(owner) ? owner : null;
}

/** True if one company owns the other, or if the same company owns both. */
export function sameGroup(a: { name: string; intro: string }, b: { name: string; intro: string }): boolean {
  const ownerOfA = ownerText(a.intro);
  const ownerOfB = ownerText(b.intro);
  if (ownerOfA && mentionsName(ownerOfA, b.name)) return true;
  if (ownerOfB && mentionsName(ownerOfB, a.name)) return true;
  // INGKA Holding runs most IKEA stores, so it is not a rival of IKEA.
  const runs = /\b(holding company|parent company|franchis\w+|(?:owns|controls|operates|runs) (?:\S+ ){0,6}(?:stores|brand))\b/i;
  if (sentences(b.intro).some((sentence) => runs.test(sentence) && mentionsName(sentence, a.name))) return true;
  return Boolean(ownerOfA && ownerOfB && baseName(ownerOfA) === baseName(ownerOfB));
}

export const isHoldingCompany = (intro: string) => /\b(holding company|parent (?:company|entity|organi[sz]ation))\b/i.test(intro);

/** Companies that work in many countries also have rivals in many countries. */
export const worksWorldwide = (text: string) =>
  /\b(multinational|worldwide|global|globally|international|in the world|world's|across the world|\d+ countries|various countries|in Europe|flag carrier)\b/i.test(text);
