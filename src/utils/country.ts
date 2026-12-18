import { COUNTRY_NAMES } from "./country-names";

/** Everyday names that differ from the standard English name. */
const ALIASES: Record<string, string> = {
  uk: "GB",
  britain: "GB",
  "great britain": "GB",
  usa: "US",
  america: "US",
  "united states of america": "US",
  uae: "AE",
  holland: "NL",
  turkey: "TR",
  türkiye: "TR",
  "czech republic": "CZ",
  "ivory coast": "CI",
  burma: "MM",
  myanmar: "MM",
  "hong kong": "HK",
  macau: "MO",
  "republic of korea": "KR",
  korea: "KR",
  "russian federation": "RU",
  "viet nam": "VN",
  "people's republic of china": "CN",
};

/** Codes that are valid in the standard but are not countries. */
const NOT_COUNTRIES = new Set(["EU", "EZ", "UN", "QO", "XA", "XB", "ZZ"]);

let codesByName: Map<string, string> | undefined;

/** Country names from a fixed table. Building it from the runtime's language data took about 40 ms on every new copy of the server. */
function getCodesByName(): Map<string, string> {
  codesByName ??= new Map(
    Object.entries(COUNTRY_NAMES)
      .filter(([code]) => !NOT_COUNTRIES.has(code))
      .map(([code, name]) => [name.toLowerCase(), code]),
  );
  return codesByName;
}

/** Turns a country name or code into its two-letter code, or null if it is not recognised. */
export function resolveCountryCode(country: string): string | null {
  const wanted = country.trim().toLowerCase();
  if (Object.hasOwn(ALIASES, wanted)) return ALIASES[wanted] ?? null;
  const codes = getCodesByName();
  const byName = codes.get(wanted);
  if (byName) return byName;
  const code = wanted.toUpperCase();
  return [...codes.values()].includes(code) ? code : null;
}

const PEOPLES: Record<string, string> = {
  indian: "IN", emirati: "AE", american: "US", british: "GB", german: "DE", french: "FR", italian: "IT", spanish: "ES",
  dutch: "NL", chinese: "CN", japanese: "JP", korean: "KR", canadian: "CA", australian: "AU", brazilian: "BR", mexican: "MX",
  saudi: "SA", egyptian: "EG", pakistani: "PK", indonesian: "ID", turkish: "TR", polish: "PL", swedish: "SE", swiss: "CH",
  nigerian: "NG", kenyan: "KE", singaporean: "SG", malaysian: "MY", thai: "TH", vietnamese: "VN", irish: "IE", portuguese: "PT",
};
/** Cities that people ask about by name. The figures still cover the whole country, and the answer says so. */
const CITIES: Record<string, string> = {
  dubai: "AE", "abu dhabi": "AE", sharjah: "AE", mumbai: "IN", delhi: "IN", bangalore: "IN", bengaluru: "IN", london: "GB",
  "new york": "US", riyadh: "SA", paris: "FR", berlin: "DE", tokyo: "JP",
};

export interface CountryMention {
  code: string;
  /** The words that were found, such as "Dubai". */
  words: string;
  isCity: boolean;
}

let finder: { pattern: RegExp; codes: Map<string, { code: string; isCity: boolean }> } | undefined;

function getFinder() {
  if (finder) return finder;
  const codes = new Map<string, { code: string; isCity: boolean }>();
  for (const list of [getCodesByName(), Object.entries(ALIASES), Object.entries(PEOPLES)]) {
    for (const [name, code] of list) codes.set(name, { code, isCity: false });
  }
  for (const [name, code] of Object.entries(CITIES)) codes.set(name, { code, isCity: true });
  // Longest first, so that "South Korea" is not read as "Korea".
  const names = [...codes.keys()].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  finder = { pattern: new RegExp(`(?<![\\p{L}\\p{N}])(${names.join("|")})(?![\\p{L}\\p{N}])`, "giu"), codes };
  return finder;
}

/** Finds countries named in a sentence, in order. Names that are also English words, such as Turkey, need a capital letter. */
const foundIn = new Map<string, CountryMention[]>();

export function findCountries(text: string): CountryMention[] {
  // The same introductions are checked many times while looking for competitors.
  const known = foundIn.get(text);
  if (known) return known.map((mention) => ({ ...mention }));
  const found = lookForCountries(text);
  if (foundIn.size >= 300) foundIn.delete(foundIn.keys().next().value!);
  foundIn.set(text, found);
  return found.map((mention) => ({ ...mention }));
}

function lookForCountries(text: string): CountryMention[] {
  const { pattern, codes } = getFinder();
  const found: CountryMention[] = [];
  for (const [, words = ""] of text.matchAll(pattern)) {
    const known = codes.get(words.toLowerCase());
    if (!known) continue;
    if (/^(turkey|chad|jordan|georgia|guinea|niger|mali|polish|togo|cuba)$/.test(words)) continue;
    if (!found.some(({ code }) => code === known.code)) found.push({ ...known, words });
  }
  // "US" is only a country in capitals, because "us" is an ordinary word.
  if (/\bU\.?S\.?(?![\p{L}])/u.test(text) && !found.some(({ code }) => code === "US")) found.push({ code: "US", words: "US", isCity: false });
  return found;
}

export const countryName = (code: string): string => COUNTRY_NAMES[code] ?? code;
