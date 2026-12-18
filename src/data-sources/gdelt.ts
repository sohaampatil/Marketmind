import { z } from "zod";
import { cleanText } from "../utils/validation";
import { load } from "./load";

const schema = z.object({
  articles: z.array(z.object({ url: z.string(), title: z.string(), seendate: z.string(), domain: z.string() })).optional(),
});

export interface NewsLead {
  title: string;
  publisher: string;
  seen: string;
  url: string;
}

/** Finds recent headlines. These are leads to read and not evidence, because the articles are not opened. */
export async function findNews(topic: string, limit = 5): Promise<NewsLead[]> {
  const words = topic.replace(/[^\p{L}\p{N} .&-]/gu, " ").trim();
  const url = new URL("https://api.gdeltproject.org/api/v2/doc/doc");
  url.search = new URLSearchParams({
    query: `"${words}" sourcelang:english`,
    mode: "artlist",
    maxrecords: "20",
    timespan: "1m",
    sort: "hybridrel",
    format: "json",
  }).toString();
  const { articles = [] } = await load("gdelt", schema, url, { operation: "news search", timeoutMs: 20_000, maxBytes: 200_000 });

  const seen = new Set<string>();
  return articles
    .flatMap(({ title, domain, seendate, url: link }): NewsLead[] => {
      const headline = cleanText(title);
      // The same agency story appears on many sites, so a repeated headline counts once.
      const key = headline.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").slice(0, 60);
      if (!/^https?:\/\//.test(link) || seen.has(key)) return [];
      seen.add(key);
      const date = /^(\d{4})(\d{2})(\d{2})/.exec(seendate);
      return [{ title: headline, publisher: cleanText(domain, 80), seen: date ? `${date[1]}-${date[2]}-${date[3]}` : "", url: link }];
    })
    .slice(0, limit);
}
