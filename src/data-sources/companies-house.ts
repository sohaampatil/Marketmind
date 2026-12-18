import { z } from "zod";
import { baseName } from "../utils/company-name";
import { cleanText } from "../utils/validation";
import { load } from "./load";
import { readSetting } from "./registry";

const schema = z.object({
  items: z
    .array(
      z.object({
        title: z.string(),
        company_number: z.string().regex(/^[A-Z0-9]{6,10}$/),
        company_status: z.string().optional(),
        date_of_creation: z.string().optional(),
      }),
    )
    .optional(),
});

/** Finds a company on the UK register. Needs COMPANIES_HOUSE_API_KEY. Returns null without an exact name match. */
export async function findUkCompany(name: string) {
  const key = readSetting("COMPANIES_HOUSE_API_KEY");
  if (!key) return null;
  const url = new URL("https://api.company-information.service.gov.uk/search/companies");
  url.search = new URLSearchParams({ q: name, items_per_page: "10" }).toString();
  const { items = [] } = await load("companies_house", schema, url, { operation: "company register search",
    maxBytes: 100_000,
    init: { headers: { Authorization: `Basic ${btoa(`${key}:`)}` } },
  });
  const match = items.find(({ title }) => baseName(title) === baseName(name));
  if (!match) return null;
  return {
    name: cleanText(match.title),
    company_number: match.company_number,
    status: match.company_status ?? null,
    incorporated: match.date_of_creation ?? null,
    url: `https://find-and-update.company-information.service.gov.uk/company/${match.company_number}`,
  };
}
