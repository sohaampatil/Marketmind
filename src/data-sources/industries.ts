/**
 * One shared list of industries, with the code that each statistics office uses for it. Without this,
 * "retail" in one source could be compared with "wholesale and retail" in another.
 */
export interface Industry {
  key: string;
  name: string;
  match: RegExp;
  /** Section of the UN's industry classification (ISIC rev. 4), used by the ILO. Often broader than the industry. */
  isic: string;
  isicName: string;
  /** European classification (NACE rev. 2), used by Eurostat. */
  nace?: string;
  /** United States classification (NAICS 2017), used by the US Census Bureau. */
  naics?: string;
  /** Chapters of the customs classification (HS), for industries that trade goods. */
  hs?: { code: string; name: string };
}

const ISIC_NAMES: Record<string, string> = {
  A: "Agriculture, forestry and fishing",
  B: "Mining and quarrying",
  C: "Manufacturing",
  D: "Electricity, gas and air conditioning supply",
  F: "Construction",
  G: "Wholesale and retail trade, repair of motor vehicles",
  H: "Transportation and storage",
  I: "Accommodation and food service activities",
  J: "Information and communication",
  K: "Financial and insurance activities",
  L: "Real estate activities",
  M: "Professional, scientific and technical activities",
  P: "Education",
  Q: "Human health and social work activities",
  R: "Arts, entertainment and recreation",
};

type Row = [key: string, name: string, match: RegExp, isic: string, nace?: string, naics?: string, hs?: [string, string]];

/** The first match wins, so narrow industries come before broad ones. */
const ROWS: Row[] = [
  ["food_delivery", "Food delivery", /\b(food|meal|grocery)[ -](delivery|ordering)\b/i, "I", "I56", "722"],
  ["restaurants", "Restaurants and food service", /\b(restaurants?|food service|caf[eé]s?|coffee shops?|fast[ -]food|catering)\b/i, "I", "I56", "722"],
  ["hotels", "Hotels and accommodation", /\b(hotels?|hospitality|accommodation|lodging|tourism)\b/i, "I", "I55", "721"],
  ["ecommerce", "E-commerce", /\b(e-?commerce|online (retail|shopping))\b/i, "G", "G479", "4541"],
  ["footwear", "Footwear", /\b(footwear|shoes?|sneakers?)\b/i, "C", "C152", "3162", ["64", "Footwear"]],
  ["clothing", "Clothing and fashion", /\b(clothing|apparel|fashion|garments?|textiles?)\b/i, "C", "C14", "315", ["61", "Knitted clothing"]],
  ["cosmetics", "Cosmetics and beauty", /\b(cosmetics?|beauty|perfumes?|skin ?care)\b/i, "C", "C204", "3256", ["33", "Perfumes and cosmetics"]],
  ["jewellery", "Jewellery", /\b(jewell?ery|gold|diamonds?)\b/i, "C", "C321", "33991", ["71", "Precious stones, metals and jewellery"]],
  ["furniture", "Furniture", /\b(furniture|furnishings?)\b/i, "C", "C31", "337", ["94", "Furniture"]],
  ["pharma", "Pharmaceuticals", /\b(pharma\w*|medicines?|drug makers?)\b/i, "C", "C21", "3254", ["30", "Pharmaceutical products"]],
  ["electric_vehicles", "Electric vehicles", /\b(electric vehicles?|evs?)\b/i, "C", "C29", "3361", ["87", "Vehicles other than railway"]],
  ["automotive", "Automotive", /\b(automo\w+|cars?|vehicles?|carmakers?)\b/i, "C", "C29", "3361", ["87", "Vehicles other than railway"]],
  ["electronics", "Electronics", /\b(electronics?|semiconductors?|smartphones?|consumer electronics|chips?)\b/i, "C", "C26", "334", ["85", "Electrical machinery and electronics"]],
  ["food_manufacturing", "Food products", /\b(food (products?|manufacturing|processing)|packaged food|snacks?)\b/i, "C", "C10", "311", ["21", "Miscellaneous edible preparations"]],
  ["beverages", "Beverages", /\b(beverages?|soft drinks?|brew\w+|beer|wine)\b/i, "C", "C11", "3121", ["22", "Beverages, spirits and vinegar"]],
  ["steel", "Steel and metals", /\b(steel|alumini?um|metals?)\b/i, "C", "C24", "331", ["72", "Iron and steel"]],
  ["oil_gas", "Oil and gas", /\b(oil|gas|petroleum)\b/i, "B", "B06", "211", ["27", "Mineral fuels and oils"]],
  ["energy", "Energy and utilities", /\b(energy|electricity|power|utilities|solar|renewables?)\b/i, "D", "D35", "2211"],
  ["real_estate", "Real estate", /\b(real estate|property|housing)\b/i, "L", "L68", "531"],
  ["construction", "Construction", /\b(construction|building)\b/i, "F", "F", "23"],
  ["airlines", "Airlines", /\b(airlines?|aviation|air transport|air travel)\b/i, "H", "H51", "481"],
  ["logistics", "Logistics and transport", /\b(logistics|transport\w*|shipping|freight|couriers?|warehous\w+|ride[ -](hailing|sharing)|taxis?)\b/i, "H", "H", "484"],
  ["telecoms", "Telecommunications", /\b(telecom\w*|mobile networks?|broadband)\b/i, "J", "J61", "517"],
  ["software", "Software and IT services", /\b(software|saas|it services|information technology|tech(nology)?|apps?|artificial intelligence|ai)\b/i, "J", "J62", "5415"],
  ["media", "Media and streaming", /\b(media|streaming|film|television|publishing|music)\b/i, "J", "J59", "512"],
  ["insurance", "Insurance", /\binsurance\b/i, "K", undefined, "5241"],
  ["banking", "Banking and finance", /\b(bank\w*|financ\w+|fintech|payments?)\b/i, "K", undefined, "5221"],
  ["education", "Education", /\b(education|schools?|universit\w+|edtech|training)\b/i, "P", undefined, "611"],
  ["healthcare", "Healthcare", /\b(health\w*|hospitals?|clinics?|medical)\b/i, "Q", undefined, "62"],
  ["fitness", "Sport and fitness", /\b(gyms?|fitness|sports?)\b/i, "R", undefined, "71394"],
  ["agriculture", "Agriculture", /\b(agricultur\w*|farming|crops?)\b/i, "A", undefined, "11", ["10", "Cereals"]],
  ["retail", "Retail", /\b(retail\w*|shops?|stores?|supermarkets?|grocer\w+)\b/i, "G", "G47", "44-45"],
  ["manufacturing", "Manufacturing", /\bmanufactur\w+\b/i, "C", "C", "31-33"],
];

export const INDUSTRIES: readonly Industry[] = ROWS.map(([key, name, match, isic, nace, naics, hs]) => ({
  key, name, match, isic,
  isicName: ISIC_NAMES[isic]!,
  ...(nace ? { nace } : {}),
  ...(naics ? { naics } : {}),
  ...(hs ? { hs: { code: hs[0], name: hs[1] } } : {}),
}));

export const findIndustry = (text: string): Industry | null => INDUSTRIES.find(({ match }) => match.test(text)) ?? null;
