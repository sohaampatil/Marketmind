/**
 * Organisations that Wikidata places in an industry without being businesses that sell in it. Ofcom, the UK's
 * telecoms regulator, and Reuters, a news agency, are both listed under "telecommunications industry", so a list of
 * UK telecoms companies would otherwise include them.
 *
 * Only the short Wikidata description is read ("British government agency", "international news agency"): it says
 * what the organisation is. A longer text could mention a regulator or a newspaper for other reasons.
 */
interface Kind {
  pattern: RegExp;
  /** What the organisation is, in words that complete "It is described as …". */
  kind: string;
  /** Industries in which such an organisation is a business, such as a news agency in media. */
  unlessIndustry?: RegExp;
}

const NOT_BUSINESSES: Kind[] = [
  {
    pattern: /\b(?:government(?:al)?|state|public|statutory|regulatory|federal|national) (?:agency|authority|body|department|regulator|commission)\b|\bregulator\b|\bministry\b|\bgovernment department\b/i,
    kind: "a government body or regulator",
  },
  {
    pattern: /\b(?:trade|industry|business|employers['’]?) (?:association|body|federation|group)\b|\blobby(?:ing)? group\b|\badvocacy (?:group|organi[sz]ation)\b|\bfoundation\b|\b(?:labou?r|trade|\p{L}*workers['’]?) union\b/iu,
    kind: "an association, foundation or union",
  },
  { pattern: /\bairport\b(?! (?:operator|company|group|holdings?)\b)/i, kind: "an airport", unlessIndustry: /\bairport/i },
  {
    pattern: /\b(?:news agency|newspaper|news organi[sz]ation|news website|wire service)\b/i,
    kind: "a news organisation",
    unlessIndustry: /\b(?:media|news|publish\w*|journalism|broadcast\w*|press)\b/i,
  },
  {
    pattern: /\b(?:university|college|school|research institute)\b/i,
    kind: "a university, school or research institute",
    unlessIndustry: /\b(?:education|research|training)\b/i,
  },
];

/**
 * The part of a description that says what the organisation is, before where it is based or what it has: "flag carrier
 * of Luxembourg with its headquarters and hub at Luxembourg Airport" is a flag carrier, not an airport.
 */
export function whatItIs(description: string): string {
  return description.split(/[,;]| (?:with|based|headquartered|hubbed|operating from|that|which|whose|and its) |\bhub at\b|\bbased at\b/i)[0]!.trim();
}

/** What kind of non-business the description says this is, or null if it may be a business in this industry. */
export function notABusiness(description: string | null, industry: string): string | null {
  if (!description) return null;
  const what = whatItIs(description);
  const found = NOT_BUSINESSES.find(({ pattern, unlessIndustry }) => pattern.test(what) && !unlessIndustry?.test(industry));
  return found?.kind ?? null;
}
