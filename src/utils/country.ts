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

const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
let codesByName: Map<string, string> | undefined;

/** Builds a list of country names from the language data included in the runtime. */
function getCodesByName(): Map<string, string> {
  if (codesByName) return codesByName;
  codesByName = new Map();
  const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
  for (const first of LETTERS) {
    for (const second of LETTERS) {
      const code = first + second;
      // Retired codes such as DD (East Germany) are rewritten to their modern one, so skip them.
      if (NOT_COUNTRIES.has(code) || Intl.getCanonicalLocales(`und-${code}`)[0] !== `und-${code}`) continue;
      const name = names.of(code);
      if (name) codesByName.set(name.toLowerCase(), code);
    }
  }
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
