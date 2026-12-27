import { z } from "zod";
import { TtlCache } from "../utils/cache";
import type { Citation } from "../utils/citations";
import { describeOperation, fetchJson } from "../utils/http";
import { parseReply } from "../utils/parse-reply";
import { commonName } from "../utils/company-name";
import { cleanText } from "../utils/validation";
import { sortedIds } from "../utils/entity-id";

const PROVIDER = "Wikipedia";
/** The most articles that Wikipedia introduces in one request. */
export const MAX_ARTICLES = 20;
const MAX_SUMMARY_LENGTH = 450;
const MAX_INTRO_LENGTH = 1500;

export interface Article {
  /** The first sentences of the article, short enough to show. */
  summary: string;
  /** A longer opening, used to see what a company does and who owns it. */
  intro: string;
  /** True if the article says the company "was" something, so it has probably closed or merged. */
  describedAsPast: boolean;
  source: Citation;
}

const linksSchema = z.object({
  entities: z.record(
    z.string(),
    z.object({ sitelinks: z.object({ enwiki: z.object({ title: z.string() }).optional() }).optional() }),
  ),
});
const articlesSchema = z.object({
  query: z.object({ pages: z.array(z.object({ title: z.string(), extract: z.string().optional() })) }).optional(),
});

const mentionsSchema = z.object({
  query: z
    .object({
      pages: z.array(z.object({ title: z.string(), links: z.array(z.object({ title: z.string() })).optional() })),
    })
    .optional(),
});
const similarSchema = z.object({
  query: z
    .object({
      pages: z.array(
        z.object({
          title: z.string(),
          index: z.number(),
          description: z.string().optional(),
          pageprops: z.object({ wikibase_item: z.string().regex(/^Q\d+$/).optional() }).optional(),
        }),
      ),
    })
    .optional(),
});

const rivalCache = new TtlCache<RivalMention[]>(60 * 60 * 1000, 100, PROVIDER);
const cache = new TtlCache<Article | null>(60 * 60 * 1000, 500, PROVIDER);
/** Article titles come from Wikidata's links to Wikipedia. */
const titleCache = new TtlCache<string | null>(60 * 60 * 1000, 500, "Wikidata");
const mentionsCache = new TtlCache<Map<string, number>>(60 * 60 * 1000, 100, PROVIDER);
const fullTextCache = new TtlCache<FullText | null>(60 * 60 * 1000, 20, PROVIDER);
const similarCache = new TtlCache<SimilarArticles>(60 * 60 * 1000, 100, PROVIDER);
/** Articles found for a name, or an empty list if there is none. */
const namesCache = new TtlCache<NamedArticle[]>(60 * 60 * 1000, 500, PROVIDER);

export function clearWikipediaCache(): void {
  cache.clear();
  titleCache.clear();
  similarCache.clear();
  rivalCache.clear();
  fullTextCache.clear();
  namesCache.clear();
  mentionsCache.clear();
}

/** The first main verb, skipping asides such as "Acme, which was the first airline, is a company". */
const MAIN_VERB = /(?<!\b(?:which|that|who) )\b(is|are|was|were) (?:an?|the|one)\b/i;

/** Removes notes in brackets that only give a pronunciation or a name in another script. */
export const withoutPronunciation = (text: string) =>
  text.replace(/ ?\((?=[^()]*(?:\[|IPA|[^\p{Script=Latin}\p{Script=Common}]))[^()]*\)/gu, "");

export function isDescribedAsPast(summary: string): boolean {
  return /^w/i.test(MAIN_VERB.exec(summary)?.[1] ?? "");
}

/**
 * Finds the English Wikipedia introduction for Wikidata entries. Entries without an article are left out.
 * Uses two requests for every 20 entries.
 */
export async function getArticles(ids: string[]): Promise<Map<string, Article>> {
  const wanted = ids.filter((id) => /^Q\d+$/.test(id)).slice(0, MAX_ARTICLES * 2);
  const unseen = wanted.filter((id) => cache.get(id) === undefined);
  const batches = [unseen.slice(0, MAX_ARTICLES), unseen.slice(MAX_ARTICLES)].filter((batch) => batch.length > 0);
  await Promise.all(batches.map(loadArticles));
  return new Map(
    wanted.flatMap((id): [string, Article][] => {
      const article = cache.get(id);
      return article ? [[id, article]] : [];
    }),
  );
}

/** Finds the title of the English Wikipedia article linked to each Wikidata entry. */
async function getTitles(ids: string[]): Promise<Map<string, string>> {
  const unseen = ids.filter((id) => titleCache.get(id) === undefined);
  if (unseen.length > 0) {
    const { entities } = await request(linksSchema, "www.wikidata.org", {
      action: "wbgetentities",
      ids: sortedIds(unseen).join("|"),
      props: "sitelinks",
      sitefilter: "enwiki",
    });
    for (const id of unseen) titleCache.set(id, entities[id]?.sitelinks?.enwiki?.title ?? null);
  }
  return new Map(
    ids.flatMap((id): [string, string][] => {
      const title = titleCache.get(id);
      return title ? [[id, title]] : [];
    }),
  );
}

export interface FullText {
  text: string;
  source: Citation;
}

/** Loads the plain text of one whole article. Returns null if there is none. Uses up to two requests. */
export async function getFullText(id: string): Promise<FullText | null> {
  const cached = fullTextCache.get(id);
  if (cached !== undefined) return cached;
  const title = (await getTitles([id])).get(id);
  let result: FullText | null = null;
  if (title) {
    const { query } = await request(articlesSchema, "en.wikipedia.org", {
      action: "query",
      prop: "extracts",
      explaintext: "1",
      exlimit: "1",
      titles: title,
    });
    const text = query?.pages[0]?.extract;
    if (text) result = { text, source: toArticle(title, "", new Date().toISOString(), "full article").source };
  }
  fullTextCache.set(id, result);
  return result;
}

const namesSchema = z.object({
  query: z
    .object({
      normalized: z.array(z.object({ from: z.string(), to: z.string() })).optional(),
      redirects: z.array(z.object({ from: z.string(), to: z.string() })).optional(),
      pages: z.array(
        z.object({
          title: z.string(),
          description: z.string().optional(),
          pageprops: z.object({ wikibase_item: z.string().regex(/^Q\d+$/).optional(), disambiguation: z.string().optional() }).optional(),
        }),
      ),
    })
    .optional(),
});

export interface NamedArticle {
  id: string;
  name: string;
  description: string | null;
}

/** The titles to try for a name. "McDonald's" is a name, but "Uber's" is not. */
const titlesFor = (name: string) => {
  const short = name.replace(/['’]s$/, "");
  return [...new Set([name, short, `${short} (company)`])];
};

/**
 * Finds the articles for names used in a text. A name can mean several things, so both "Target" and
 * "Target (company)" are returned, and the caller picks the one that is a company. Uses one request.
 */
export async function findByName(names: string[]): Promise<Map<string, NamedArticle[]>> {
  const asked = names.filter((name) => !/[|#<>[\]{}]/.test(name)).slice(0, Math.floor(MAX_TITLES / 3));
  const found = new Map<string, NamedArticle[]>();
  // Names looked up in the last hour are answered from memory; only the others are asked for.
  const wanted = asked.filter((name) => {
    const known = namesCache.get(name);
    if (known === undefined) return true;
    if (known.length > 0) found.set(name, known);
    return false;
  });
  if (wanted.length === 0) return found;
  const { query } = await request(namesSchema, "en.wikipedia.org", {
    action: "query",
    prop: "pageprops|description",
    ppprop: "wikibase_item|disambiguation",
    redirects: "1",
    titles: [...new Set(wanted.flatMap(titlesFor))].join("|"),
  });
  const moved = new Map([...(query?.normalized ?? []), ...(query?.redirects ?? [])].map(({ from, to }): [string, string] => [from, to]));
  const pages = new Map((query?.pages ?? []).map((page): [string, typeof page] => [page.title, page]));
  for (const name of wanted) {
    const articles = titlesFor(name).flatMap((title): NamedArticle[] => {
      // A name can be corrected first and redirected after that.
      const page = pages.get(moved.get(moved.get(title) ?? title) ?? moved.get(title) ?? title);
      const id = page?.pageprops?.wikibase_item;
      if (!page || !id || page.pageprops?.disambiguation !== undefined) return [];
      return [{ id, name: cleanText(page.title.replace(/ \([^)]*\)$/, "")), description: page.description ? cleanText(page.description) : null }];
    });
    if (articles.length > 0) found.set(name, articles);
    namesCache.set(name, articles);
  }
  return found;
}

const rivalsSchema = z.object({
  query: z
    .object({
      search: z.array(z.object({ title: z.string(), snippet: z.string() })),
      // Wikipedia leaves "pages" out when the search finds nothing. That is an answer, not a failure.
      pages: similarSchema.shape.query.unwrap().shape.pages.optional(),
    })
    .optional(),
});

export interface RivalMention extends NamedArticle {
  /** The words around the match. */
  snippet: string;
  source: Citation;
}

const RIVAL_PHRASES = ["compete with", "competes with", "competing with", "competitor", "competitors", "rival", "rivals", "competition from", "competitors such as"];
/** Wikipedia refuses longer searches. */
const MAX_SEARCH_LENGTH = 300;

/**
 * Finds articles that call this company a competitor, because the article about Nike may not mention Adidas
 * when the one about Adidas mentions Nike. Uses one request.
 */
export async function findRivalMentions(name: string): Promise<RivalMention[]> {
  const cached = rivalCache.get(name);
  if (cached) return cached;
  const plainName = name.replace(/["\\]/g, "");
  const search = RIVAL_PHRASES.map((phrase) => `"${phrase} ${plainName}"`)
    .reduce((query, part) => (`${query} OR ${part}`.length <= MAX_SEARCH_LENGTH ? `${query} OR ${part}` : query));
  const { query } = await request(rivalsSchema, "en.wikipedia.org", {
    action: "query",
    list: "search",
    srsearch: search,
    srlimit: "30",
    srprop: "snippet",
    generator: "search",
    gsrsearch: search,
    gsrlimit: "30",
    prop: "pageprops|description",
    ppprop: "wikibase_item",
  });
  const pages = new Map((query?.pages ?? []).map((page): [string, typeof page] => [page.title, page]));
  const mentions = (query?.search ?? []).flatMap(({ title, snippet }): RivalMention[] => {
    const page = pages.get(title);
    const id = page?.pageprops?.wikibase_item;
    if (!id) return [];
    return [{
      id,
      name: cleanText(title.replace(/ \([^)]*\)$/, "")),
      description: page.description ? cleanText(page.description) : null,
      snippet: cleanText(snippet.replace(/<[^>]*>/g, "").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&")),
      source: toArticle(title, "", new Date().toISOString()).source,
    }];
  });
  rivalCache.set(name, mentions);
  return mentions;
}

export interface SimilarArticles {
  /** Most similar first. */
  articles: { id: string; name: string; description: string | null }[];
  source: Citation | null;
}

/** Finds articles whose wording is most like the articles for these Wikidata entries. Uses up to two requests. */
/** How many similar articles are asked for. */
export const MAX_SIMILAR = 50;

export async function findSimilarArticles(ids: string[]): Promise<SimilarArticles> {
  const key = ids.join();
  const cached = similarCache.get(key);
  if (cached) return cached;
  const titles = [...(await getTitles(ids)).values()];
  const result: SimilarArticles = { articles: [], source: null };
  if (titles.length > 0) {
    const search = `morelike:${titles.join("|")}`;
    const { query } = await request(similarSchema, "en.wikipedia.org", {
      action: "query",
      generator: "search",
      gsrsearch: search,
      gsrnamespace: "0",
      gsrlimit: String(MAX_SIMILAR),
      prop: "pageprops|description",
      ppprop: "wikibase_item",
    });
    result.articles = (query?.pages ?? [])
      .sort((a, b) => a.index - b.index)
      .flatMap(({ title, description, pageprops }) =>
        pageprops?.wikibase_item
          ? [{
              id: pageprops.wikibase_item,
              // Wikipedia adds a note to shared names, such as "Peacock (streaming service)".
              name: cleanText(title.replace(/ \([^)]*\)$/, "")),
              description: description ? cleanText(description) : null,
            }]
          : [],
      );
    result.source = {
      source_name: "Wikipedia",
      source_url: `https://en.wikipedia.org/w/index.php?${new URLSearchParams({ search, ns0: "1", fulltext: "1" })}`,
      retrieved_at: new Date().toISOString(),
      data_type: "Search for similar encyclopedia articles",
      evidence_status: "source_derived",
    };
  }
  similarCache.set(key, result);
  return result;
}

/**
 * Finds businesses whose article title is exactly this name, such as "Zara (retailer)" for Zara. Wikipedia ranks
 * its search by how much each article is read, so a famous brand comes before people and places with the same name.
 * Only titles with the same name are kept, so this never swaps one company for another. Uses one request.
 */
export async function findBusinessArticles(name: string): Promise<NamedArticle[]> {
  const words = name.replace(/[^\p{L}\p{N}&'’. -]/gu, " ").trim();
  if (!words) return [];
  const { query } = await request(similarSchema, "en.wikipedia.org", {
    action: "query",
    generator: "search",
    gsrsearch: `${words} company`,
    gsrnamespace: "0",
    gsrlimit: "8",
    prop: "pageprops|description",
    ppprop: "wikibase_item",
  });
  return (query?.pages ?? [])
    .sort((a, b) => a.index - b.index)
    .flatMap(({ title, description, pageprops }) => {
      const shown = cleanText(title.replace(/ \([^)]*\)$/, ""));
      return pageprops?.wikibase_item && commonName(shown) === commonName(name)
        ? [{ id: pageprops.wikibase_item, name: shown, description: description ? cleanText(description) : null }]
        : [];
    });
}

/** The most titles that Wikipedia accepts in one request. */
const MAX_TITLES = 50;

/**
 * Counts how the articles refer to each other: 1 if only one links to the other, 2 if both do.
 * Companies that are not linked either way are left out. Uses up to three requests.
 */
export async function countMentions(ownIds: string[], otherIds: string[]): Promise<Map<string, number>> {
  const key = [...ownIds, "/", ...otherIds].join();
  const cached = mentionsCache.get(key);
  if (cached) return cached;
  const titles = await getTitles([...ownIds, ...otherIds].slice(0, MAX_TITLES));
  const own = ownIds.flatMap((id) => titles.get(id) ?? []);
  const others = otherIds.flatMap((id) => titles.get(id) ?? []);
  const counts = new Map<string, number>();
  if (own.length === 0 || others.length === 0) return counts;

  const links = (from: string[], to: string[]) =>
    request(mentionsSchema, "en.wikipedia.org", {
      action: "query",
      prop: "links",
      titles: from.join("|"),
      pltitles: to.join("|"),
      pllimit: "max",
    });
  const [outgoing, incoming] = await Promise.all([links(own, others), links(others, own)]);
  const mentioned = new Set(outgoing.query?.pages.flatMap((page) => (page.links ?? []).map(({ title }) => title)));
  const mentioning = new Set(incoming.query?.pages.filter((page) => page.links?.length).map(({ title }) => title));
  for (const id of otherIds) {
    const title = titles.get(id);
    if (!title) continue;
    const count = Number(mentioned.has(title)) + Number(mentioning.has(title));
    if (count > 0) counts.set(id, count);
  }
  mentionsCache.set(key, counts);
  return counts;
}

async function loadArticles(ids: string[]): Promise<void> {
  const titles = await getTitles(ids);
  const known = [...titles.values()];

  const summaries = new Map<string, string>();
  if (known.length > 0) {
    const { query } = await request(articlesSchema, "en.wikipedia.org", {
      action: "query",
      prop: "extracts",
      exintro: "1",
      explaintext: "1",
      exsentences: "4",
      exlimit: String(MAX_ARTICLES),
      titles: known.join("|"),
    });
    for (const { title, extract } of query?.pages ?? []) {
      if (extract) summaries.set(title, cleanText(withoutPronunciation(extract), MAX_INTRO_LENGTH));
    }
  }

  const retrievedAt = new Date().toISOString();
  for (const id of ids) {
    const title = titles.get(id);
    const summary = title ? summaries.get(title) : undefined;
    cache.set(id, title && summary ? toArticle(title, summary, retrievedAt) : null);
  }
}

/** Shortens an introduction at the end of a sentence. */
function summarise(intro: string): string {
  if (intro.length <= MAX_SUMMARY_LENGTH) return intro;
  const end = intro.lastIndexOf(". ", MAX_SUMMARY_LENGTH);
  return end > 60 ? intro.slice(0, end + 1) : cleanText(intro, MAX_SUMMARY_LENGTH);
}

function toArticle(title: string, intro: string, retrievedAt: string, part = "opening sentences, shortened"): Article {
  return {
    summary: summarise(intro),
    intro,
    describedAsPast: isDescribedAsPast(intro),
    source: {
      source_name: "Wikipedia",
      source_url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_"))}`,
      retrieved_at: retrievedAt,
      data_type: "Community-edited encyclopedia article",
      evidence_status: "source_derived",
      attribution: `Wikipedia contributors, "${cleanText(title)}", ${part}. Licensed under CC BY-SA 4.0.`,
    },
  };
}

/** The provider is named after the host that is asked, so a Wikidata failure is never reported as Wikipedia's. */
const providerFor = (host: string) => (host === "www.wikidata.org" ? "Wikidata" : PROVIDER);

async function request<T>(schema: z.ZodType<T>, host: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`https://${host}/w/api.php`);
  url.search = new URLSearchParams({ ...params, format: "json", formatversion: "2" }).toString();
  const provider = providerFor(host);
  return parseReply(provider, schema, await fetchJson(url, { provider }), describeOperation(url));
}

export interface LeftOut {
  name: string;
  reason: string;
  source: Citation;
  wikidata_id?: string;
  /** For a company left out for belonging to the same group: each ownership link, with its statement or quote. */
  ownership_chain?: unknown[];
}

/**
 * Removes companies that Wikipedia describes in the past tense. Wikidata often has no closing date for them.
 * If Wikipedia cannot be reached, nothing is removed and `checked` is false.
 */
export async function removePastCompanies<T extends { id: string; name: string }>(
  companies: T[],
): Promise<{ current: T[]; leftOut: LeftOut[]; checked: boolean }> {
  let articles: Map<string, Article>;
  try {
    articles = await getArticles(companies.map(({ id }) => id));
  } catch {
    return { current: companies, leftOut: [], checked: false };
  }
  const isPast = ({ id }: T) => articles.get(id)?.describedAsPast === true;
  return {
    current: companies.filter((company) => !isPast(company)),
    leftOut: companies.filter(isPast).map(({ id, name }) => ({
      name,
      reason: "Wikipedia describes it in the past tense, so it has probably closed, merged or been renamed.",
      source: articles.get(id)!.source,
    })),
    checked: true,
  };
}

/** Explains how far the results can be trusted to contain only active companies. */
export const closureNote = (checked: boolean) =>
  checked
    ? "Companies that Wikipedia describes in the past tense were left out. Others may still have closed, especially those without a Wikipedia article."
    : "Wikipedia could not be reached to check for closed companies, so some of these may have closed or merged.";
