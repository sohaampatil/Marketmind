import { isInEurostat } from "../data-sources/eurostat";
import { findIndustry, type Industry } from "../data-sources/industries";
import { getSource, isReady, SOURCES, type SourceId } from "../data-sources/registry";
import { countryName, findCountries, resolveCountryCode } from "../utils/country";
import { InputError } from "../utils/errors";
import { MAX_OUTSIDE_REQUESTS } from "../utils/request-scope";

export const TOPICS = ["market", "competitors", "brand", "consumer", "growth", "financials"] as const;
export type Topic = (typeof TOPICS)[number];

const TOPIC_WORDS: Record<Topic, RegExp> = {
  competitors: /\b(compet\w*|rivals?|alternatives? to|substitutes?|versus|vs)\b/i,
  financials: /\b(revenues?|turnover|sales figures|profits?|profitab\w+|net income|earnings (report|of)|financials?|total assets|annual report)\b/i,
  brand: /\b(brands?|reputation|perception|image|who (owns|is)|owned by|founded|founder|headquarter\w*|company profile|overview of)\b/i,
  consumer: /\b(consumers?|customers?|demand|audience|demograph\w+|population|inhabitants|people (?:live|lived|living)|buyers?|spending|income|preferences?|internet (users?|access|use))\b/i,
  growth: /\b(opportunit\w+|swot|pestle?|risks?|expand\w*|expansion|enter(ing)?|launch\w*|strategy|position\w*|should (i|we)|feasib\w+)\b/i,
  market: /\b(market|industry|sector|gdp|econom\w+|inflation|unemployment|imports?|exports?|trade|growth|growing|grown|trends?|tam|sam|som|employment)\b/i,
};

/** Things people often ask for that no connected source provides. Saying so is better than letting an AI app guess. */
const UNAVAILABLE: { words: RegExp; item: string; reason: string }[] = [
  { words: /\bmarket shares?\b|\bshare of (?:the |its )?(?:\w+ ){0,3}market\b/i, item: "Market share", reason: "No connected source publishes market shares. They are normally sold by research firms." },
  { words: /\b(pric(e|es|ing)|fees?|commission|how (?:expensive|cheap|costly)|how much (?:do|does|is|are|will|would) .*(?:cost|charge)|(?:subscription|delivery|service) (?:costs?|charges?))\b/i, item: "Prices", reason: "No connected source lists prices. Check the companies' own websites." },
  { words: /\b(reviews?|sentiment|perception|reputation|satisfaction|nps|loyalty|(?:customers?|consumers?|users?|people|shoppers?|buyers?|guests?) (?:think|say|feel|like|love|hate|prefer)|opinions? (?:of|on|about))\b/i, item: "Customer opinion", reason: "No connected source measures what customers think." },
  { words: /\b(valuation|valued at|funding|raised|investors?|share price|stock price|market cap\w*)\b/i, item: "Valuation, funding and share price", reason: "No connected source covers these." },
  { words: /\b(active users?|monthly users?|daily users?|subscribers?|number of customers|how many (customers|users|orders|downloads)|churn|retention|downloads)\b/i, item: "Customer and user numbers", reason: "No connected source reports these." },
  { words: /\b(regulat\w+|laws?|licen[cs]\w*|legal|compliance|tax(es)?|permits?)\b/i, item: "Laws and licences", reason: "No connected source covers regulation. Ask the official government authority." },
  { words: /\b(advertis\w+|marketing (spend|budget)|ad spend)\b/i, item: "Advertising spending", reason: "No connected source reports this." },
  { words: /\b(profit margins?|gross margins?|unit economics|cac|ltv|customer acquisition cost)\b.*\b(industry|average|typical|benchmark)|\b(unit economics|cac|ltv|customer acquisition cost)\b/i, item: "Industry margins and unit costs", reason: "No connected source reports these." },
  { words: /\b(ceo|salar(y|ies)|compensation|net worth|executives?)\b/i, item: "People and their pay", reason: "MarketMind does not collect information about individuals." },
  { words: /\b(predict\w*|forecast\w*|will .* (be|reach) (in|by) 20\d\d|by 20[3-9]\d)\b/i, item: "Industry and company forecasts", reason: "Only country-level IMF forecasts are connected." },
  { words: /\bmarket (size|value)|size of the .*market|how (big|large) is the .*market|\b(tam|sam|som)\b/i, item: "Market size", reason: "" },
];

export interface Period {
  from: number;
  to: number;
}

/** Reads "in 2023", "from 2019 to 2023", "since 2020" or "last five years". */
export function findPeriod(text: string): Period | null {
  const thisYear = new Date().getUTCFullYear();
  const words: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, ten: 10 };
  const last = /\b(?:last|past) (\d{1,2}|two|three|four|five|ten) years\b/i.exec(text);
  if (last) {
    const years = words[last[1]!.toLowerCase()] ?? Number(last[1]);
    return { from: thisYear - Math.min(Math.max(years, 1), 25), to: thisYear - 1 };
  }
  const years = [...text.matchAll(/(?<!\d)(19[5-9]\d|20\d\d)(?!\d)/g)].map(([year]) => Number(year));
  if (years.length === 0) return null;
  if (/\bsince\b/i.test(text)) return { from: Math.min(...years), to: thisYear - 1 };
  return { from: Math.min(...years), to: Math.max(...years) };
}

const NOT_NAMES = new Set(
  ("what who which how why when where is are was were do does did can could should would will has have had the a an and or of in on for to from by with about " +
    "tell give show find list compare explain analyse analyze research describe identify summarise summarize write make create use using please i we my our your their its " +
    "tam sam som swot pestle pest gdp usd eur aed inr gbp b2b b2c saas ai it cagr kpi roi nps ceo market industry sector company companies competitor competitors " +
    "competition rival rivals revenue growth business top main biggest largest latest current marketmind europe asia africa gcc mena middle east " +
    "recent recently academic scientific scholarly papers studies statistics stats trends summary " +
    "january february march april may june july august september october november december q1 q2 q3 q4 net total annual").split(" "),
);

/** Fine as part of a name, such as American Airlines, but not a name alone. */
const NOT_ALONE = new Set(
  ("indian american british european asian african arab arabian chinese japanese korean german french italian spanish canadian australian brazilian turkish saudi emirati " +
    "global national international united general first new online digital local").split(" "),
);

const isCountry = (name: string) => findCountries(name)[0]?.words.length === name.length;

/** Possible company names in a question: words with capitals, or whatever follows "competitors of". Each is checked later. */
export function findNameCandidates(question: string): string[] {
  const found: string[] = [];
  const after = /\b(?:compet\w+|rivals?|alternatives?|revenue|profit|net income|profile|overview|swot(?: analysis)?)\s+(?:of|to|for|with|against)\s+([^?.,;]+)/i.exec(question)?.[1];
  if (after) found.push(after.replace(/\s+(in|and|for|from|during|within|across|who|that|since|between|by)\s.*$/i, "").replace(/\s+(19|20)\d\d$/, ""));
  for (const [name] of question.matchAll(/(?<![\p{L}\p{N}])[\p{Lu}\d][\p{L}\p{N}&'’.-]*(?:\s+(?:&\s+)?[\p{Lu}\d][\p{L}\p{N}&'’.-]*)*/gu)) {
    if (isCountry(name)) continue;
    const words = name.split(/\s+/);
    const isPlain = (word = "") => NOT_NAMES.has(word.toLowerCase().replace(/['’.]s?$/u, ""));
    while (words.length > 0 && isPlain(words[0])) words.shift();
    while (words.length > 0 && isPlain(words.at(-1))) words.pop();
    found.push(words.join(" "));
  }
  const names = found.map((name) => name.trim().replace(/['’]s$/u, "").replace(/[.\s]+$/, ""));
  return [...new Set(names)].filter((name) => {
    if (!/\p{L}/u.test(name) || name.length < 2 || name.length > 60 || NOT_NAMES.has(name.toLowerCase()) || NOT_ALONE.has(name.toLowerCase())) return false;
    return !isCountry(name);
  });
}

export interface Question {
  question: string;
  company?: string;
  country?: string;
  industry?: string;
  topics?: Topic[];
}

export interface Understood {
  countryCode: string | null;
  countryName: string | null;
  otherCountries: string[];
  industry: Industry | null;
  industryText: string | null;
  period: Period | null;
  topics: Topic[];
  /** Asked for, but not covered by any source. */
  unavailable: { item: string; reason: string }[];
  /** True if nothing that was asked for is covered. */
  onlyUnavailable: boolean;
  wantsNews: boolean;
  wantsPapers: boolean;
  wantsForecast: boolean;
  notes: string[];
}

export function understand({ question, company, country, industry, topics }: Question): Understood {
  const notes: string[] = [];
  // "Air India" is a company here and not a country.
  const text = company ? question.replaceAll(company, " ") : question;
  const mentions = findCountries(text);
  let code = country ? resolveCountryCode(country) : null;
  if (country && !code) {
    const city = findCountries(country)[0];
    if (!city) throw new InputError("Country was not recognised. Use a full English name or a two-letter code, such as India or IN.");
    code = city.code;
    if (city.isCity) mentions.unshift(city);
  }
  code ??= mentions[0]?.code ?? null;
  const city = mentions.find((mention) => mention.isCity && mention.code === code);
  if (city) notes.push(`No connected source has figures for ${city.words} alone, so they cover all of ${countryName(city.code)}.`);
  const others = mentions.filter((mention) => mention.code !== code).map((mention) => countryName(mention.code));
  if (others.length > 0) notes.push(`Only ${countryName(code!)} was researched. Ask again for ${others.join(" and ")}.`);
  if (!code && /\b(europe|gcc|mena|middle east|asia|africa|latin america|global|worldwide)\b/i.test(text)) {
    notes.push("Regions are not supported. Ask about one country at a time.");
  }

  const matchedIndustry = findIndustry(industry ?? text);
  if (industry && !matchedIndustry) {
    notes.push(`"${industry}" is not in MarketMind's list of industries, so no industry statistics were collected.`);
  }

  const asked = TOPICS.filter((topic) => TOPIC_WORDS[topic].test(text));
  const unavailable = UNAVAILABLE.filter(({ words }) => words.test(text));
  let chosen: Topic[] = topics && topics.length > 0 ? topics : asked;
  // "Market share" and "customer reviews" mention a topic, but ask for something that no source has.
  const rest = unavailable.reduce((left, { words }) => left.replace(new RegExp(words.source, "gi"), " "), text).replace(/\b(industry|market|sector|brands?|customers?)\b/gi, " ");
  const onlyUnavailable = unavailable.length > 0 && !topics && !TOPICS.some((topic) => TOPIC_WORDS[topic].test(rest));
  // Who a company is and what it earns cannot be answered without a company.
  if (!company) chosen = chosen.filter((topic) => topic !== "brand" && topic !== "financials");
  if (chosen.length === 0) chosen = company ? ["brand", "competitors"] : ["market"];
  let period = findPeriod(text);
  const thisYear = new Date().getUTCFullYear();
  if (period && period.from > thisYear) {
    notes.push(`There are no figures for ${period.from === period.to ? period.from : `${period.from} to ${period.to}`} yet, so the latest ones are given.`);
    period = null;
  }
  return {
    countryCode: code,
    countryName: code ? countryName(code) : null,
    otherCountries: others,
    industry: matchedIndustry,
    industryText: industry ?? matchedIndustry?.name ?? null,
    period,
    topics: TOPICS.filter((topic) => chosen.includes(topic)),
    unavailable: unavailable.map(({ item, reason }) => ({ item, reason })),
    onlyUnavailable,
    wantsNews: /\b(news|recent(ly)?|latest (news|developments|trends)|trends?|happening)\b/i.test(text),
    wantsPapers: /\b(academic|scientific|scholarly|papers?|studies|study|journals?|literature|peer[- ]reviewed)\b/i.test(text),
    wantsForecast: /\b(forecast\w*|outlook|next year|project(ed|ion)s?|future|expected)\b/i.test(text),
    notes,
  };
}

export interface PlanStep {
  source: SourceId;
  reason: string;
  requests: number;
}
export interface Plan {
  steps: PlanStep[];
  skipped: { source: SourceId; reason: string }[];
  has: (id: SourceId) => boolean;
}

/** Chooses the sources that can help with this question, most useful first, and stays within the request limit. */
export function planSources(asked: Understood, company: { hasFilings: boolean; alreadyUsed: number } | null): Plan {
  const { topics, countryCode, industry } = asked;
  const wants = (...wanted: Topic[]) => wanted.some((topic) => topics.includes(topic));
  const steps: PlanStep[] = [];
  const skipped: Plan["skipped"] = [];
  let used = company?.alreadyUsed ?? 0;
  const consider = (source: SourceId, useful: boolean, requests: number, reason: string, whyNot: string) => {
    const info = getSource(source);
    if (!useful) skipped.push({ source, reason: whyNot });
    else if (!isReady(info)) {
      skipped.push({ source, reason: info.integration === "needs_key" ? `It needs a free key in the setting ${info.key_setting}.` : info.notes });
    } else if (used + requests > MAX_OUTSIDE_REQUESTS) {
      skipped.push({ source, reason: "Adding it would pass the limit on requests for one question. Ask about this part separately." });
    } else {
      used += requests;
      steps.push({ source, reason, requests });
    }
  };
  const needsCompetitors = Boolean(company) && wants("competitors", "growth");
  const needsCountry = Boolean(countryCode) && wants("market", "consumer", "growth");
  const noCountry = countryCode ? "Not needed for this question." : "No country was given.";
  const noIndustry = industry ? noCountry : "No industry was recognised in the question.";

  consider("sec_edgar", Boolean(company?.hasFilings) && wants("financials", "growth", "brand"), 10, "Yearly figures from the company's own filings.",
    company ? (company.hasFilings ? "Not needed for this question." : "No US filing number is known for the company.") : "No company was identified.");
  if (needsCompetitors) {
    steps.push({ source: "wikipedia", reason: "Sentences that say which companies compete.", requests: 25 });
    used += 25;
  }
  consider("imf", needsCountry, 1, "GDP, growth, inflation, population and unemployment, with history.", noCountry);
  consider("eurostat", needsCountry && Boolean(industry?.nace) && isInEurostat(countryCode!), 1, "Official industry turnover, jobs and number of companies.",
    countryCode && !isInEurostat(countryCode) ? "It only covers Europe." : noIndustry);
  consider("us_census", needsCountry && countryCode === "US" && Boolean(industry?.naics), 1, "Business locations, jobs and pay in the industry.", "It only covers industries in the United States.");
  consider("ilostat", needsCountry, 3, "Jobs in the industry, average earnings and national inflation.", noCountry);
  consider("world_bank", needsCountry, (needsCompetitors ? 3 : 8) * (asked.period ? 2 : 1), "A second set of country figures to compare with the IMF, and internet use.", noCountry);
  consider("un_comtrade", needsCountry && wants("market", "growth") && Boolean(industry?.hs), 4, "Imports and exports of the industry's goods.",
    industry && !industry.hs ? "This industry sells services, which customs records do not cover." : noIndustry);
  consider("openalex", Boolean(industry) && (asked.wantsPapers || wants("consumer", "growth")), 1, "Academic papers to read. Their findings are not used.", industry ? "Not needed for this question." : "No industry was recognised in the question.");
  consider("enterprise_surveys", needsCountry && wants("growth"), 1, "Which business surveys exist for the country.", "Not needed for this question.");
  consider("gdelt", (asked.wantsNews || wants("brand")) && Boolean(company || industry), 1, "Recent headlines to read. They are not used as evidence.", "The question does not ask about news.");
  consider("companies_house", Boolean(company) && countryCode === "GB", 1, "The official UK register.", "It only covers companies in the United Kingdom.");
  if (countryCode === "AE") {
    for (const { id, notes } of SOURCES) if (id === "uae_fcsc" || id === "dubai_pulse") skipped.push({ source: id, reason: notes });
  }
  return { steps, skipped, has: (id) => steps.some(({ source }) => source === id) };
}
