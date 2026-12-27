import { ISO_CODES_BY_ENTITY } from "../providers/wikidata-iso-codes";

/**
 * Market regions, used to tell a company's regional rivals from similar companies far away. Based on the UN M49
 * sub-regions, joined where companies usually compete across them: Turkey and Cyprus are with Europe (UN M49 puts them
 * in Western Asia), Mexico is with Latin America, and the Gulf and North Africa form one region.
 */
const REGIONS: Readonly<Record<string, string>> = {
  Europe:
    "AD AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GI GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR UA VA XK",
  "Middle East and North Africa": "AE BH DZ EG IL IQ IR JO KW LB LY MA OM PS QA SA SD SY TN YE",
  "Sub-Saharan Africa":
    "AO BF BI BJ BW CD CF CG CI CM CV DJ ER ET GA GH GM GN GQ GW KE KM LR LS MG ML MR MU MW MZ NA NE NG RW SC SL SN SO SS ST SZ TD TG TZ UG ZA ZM ZW",
  "East Asia": "CN HK JP KP KR MN MO TW",
  "Southeast Asia": "BN ID KH LA MM MY PH SG TH TL VN",
  "South Asia": "AF BD BT IN LK MV NP PK",
  "Central Asia and the Caucasus": "AM AZ GE KG KZ TJ TM UZ",
  "North America": "BM CA GL PM US",
  "Latin America and the Caribbean":
    "AG AI AR AW BB BL BO BQ BR BS BZ CL CO CR CU CW DM DO EC FK GD GT GY HN HT JM KN KY LC MQ MS MX NI PA PE PY SR SV SX TC TT UY VC VE VG",
  Oceania: "AU CK FJ FM KI MH MP NC NR NU NZ PF PG PW SB TK TO TV VU WF WS",
};

const REGION_OF = new Map(Object.entries(REGIONS).flatMap(([region, codes]) => codes.split(" ").map((code): [string, string] => [code, region])));

/** The region of a two-letter country code, or null if it is not in the table. */
export const regionOf = (iso2: string): string | null => REGION_OF.get(iso2.toUpperCase()) ?? null;

/** The regions of these countries, without repeats, in the order given. */
export const regionsOf = (iso2s: readonly string[]): string[] => [...new Set(iso2s.flatMap((code) => regionOf(code) ?? []))];

/** The Wikidata ids of the countries in these regions, as listed in the ISO code copy, sorted by id. */
export function countryIdsIn(regions: readonly string[]): string[] {
  const wanted = new Set(regions);
  return Object.entries(ISO_CODES_BY_ENTITY)
    .filter(([, iso2]) => wanted.has(regionOf(iso2) ?? ""))
    .map(([id]) => id)
    .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}
