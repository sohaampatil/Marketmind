/**
 * Every source that MarketMind knows about. This is also the list of websites that the server may contact,
 * so adding a host here is a security decision. Connection results are from December 2026.
 */
export type SourceId =
  | "world_bank" | "imf" | "un_comtrade" | "eurostat" | "us_census" | "ilostat" | "enterprise_surveys"
  | "sec_edgar" | "companies_house" | "openalex" | "gdelt" | "wikidata" | "wikipedia"
  | "uae_fcsc" | "dubai_pulse";

/** How much a source counts as proof. Regulators and statistics offices publish the original figures. */
export type Authority = "official" | "regulatory" | "academic" | "community" | "news_discovery";

export interface SourceInfo {
  id: SourceId;
  name: string;
  category: string;
  authority: Authority;
  official_url: string;
  api_endpoint: string | null;
  hosts: string[];
  authentication: "none" | "free_key" | "credentials";
  /** Name of the setting that holds the key. Never the key itself. */
  key_setting?: string;
  data_categories: string[];
  coverage: string;
  update_frequency: string;
  rate_limit: string;
  /** Shortest gap between two requests, for sources that ask for one. */
  min_interval_ms?: number;
  licence: string;
  attribution: string;
  /** `connected`: used by the tools. `needs_key`: built, but off until a key is set. `unavailable`: cannot be used, with the reason in `notes`. */
  integration: "connected" | "needs_key" | "unavailable";
  notes: string;
}

export const SOURCES: readonly SourceInfo[] = [
  {
    id: "world_bank", name: "World Bank Open Data", category: "Economy", authority: "official",
    official_url: "https://data.worldbank.org", api_endpoint: "https://api.worldbank.org/v2/", hosts: ["api.worldbank.org"],
    authentication: "none", data_categories: ["GDP", "growth", "inflation", "population", "internet use", "trade share"],
    coverage: "About 215 economies", update_frequency: "Several times a year", rate_limit: "Not published",
    licence: "CC BY 4.0", attribution: "The World Bank: World Development Indicators", integration: "connected",
    notes: "Sometimes answers with HTTP 502 or takes over 15 seconds. The IMF covers the main figures when it does.",
  },
  {
    id: "imf", name: "IMF World Economic Outlook", category: "Economy", authority: "official",
    official_url: "https://data.imf.org", api_endpoint: "https://api.imf.org/external/sdmx/3.0/", hosts: ["api.imf.org"],
    authentication: "none", data_categories: ["GDP", "growth", "inflation", "population", "unemployment", "forecasts"],
    coverage: "About 196 economies", update_frequency: "April and October", rate_limit: "Not published",
    licence: "IMF terms of use, free with attribution", attribution: "International Monetary Fund, World Economic Outlook", integration: "connected",
    notes: "Recent years are estimates or forecasts and are labelled so.",
  },
  {
    id: "un_comtrade", name: "UN Comtrade", category: "Trade", authority: "official",
    official_url: "https://comtradeplus.un.org", api_endpoint: "https://comtradeapi.un.org/public/v1/preview/", hosts: ["comtradeapi.un.org"],
    authentication: "none", data_categories: ["imports", "exports", "product categories"],
    coverage: "About 200 reporting economies", update_frequency: "Continuously, usually one to two years behind", rate_limit: "Preview: one year per request, 500 rows, about one request every 3 seconds",
    min_interval_ms: 3_200, licence: "UN terms, free for use with attribution", attribution: "United Nations Comtrade database", integration: "connected",
    notes: "The free preview gives one year at a time.",
  },
  {
    id: "eurostat", name: "Eurostat", category: "Industry", authority: "official",
    official_url: "https://ec.europa.eu/eurostat", api_endpoint: "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/", hosts: ["ec.europa.eu"],
    authentication: "none", data_categories: ["industry turnover", "enterprises", "employment", "value added"],
    coverage: "European Union and EFTA", update_frequency: "Yearly for business statistics", rate_limit: "Not published",
    licence: "Free reuse with attribution (2011/833/EU)", attribution: "Source: Eurostat", integration: "connected",
    notes: "The only connected source with official industry turnover. Finance, education and health are not covered.",
  },
  {
    id: "us_census", name: "US Census Bureau", category: "Industry", authority: "official",
    official_url: "https://www.census.gov/data/developers.html", api_endpoint: "https://api.census.gov/data/", hosts: ["api.census.gov"],
    authentication: "free_key", key_setting: "CENSUS_API_KEY", data_categories: ["establishments", "employment", "payroll"],
    coverage: "United States", update_frequency: "Yearly", rate_limit: "Not published with a key",
    licence: "US public domain", attribution: "U.S. Census Bureau, County Business Patterns", integration: "needs_key",
    notes: "Refuses requests without a free key. Built from the documentation, and not tested against the real service.",
  },
  {
    id: "ilostat", name: "ILOSTAT", category: "Labour", authority: "official",
    official_url: "https://ilostat.ilo.org", api_endpoint: "https://rplumber.ilo.org/data/indicator/", hosts: ["rplumber.ilo.org"],
    authentication: "none", data_categories: ["employment by industry", "unemployment", "earnings", "inflation"],
    coverage: "About 190 economies", update_frequency: "Continuously", rate_limit: "Not published",
    licence: "CC BY 4.0", attribution: "International Labour Organization, ILOSTAT", integration: "connected",
    notes: "Industries are broad sections, such as all wholesale and retail trade.",
  },
  {
    id: "enterprise_surveys", name: "World Bank Enterprise Surveys", category: "Business environment", authority: "official",
    official_url: "https://microdata.worldbank.org/collections/enterprise_surveys", api_endpoint: "https://microdata.worldbank.org/index.php/api/catalog/search", hosts: ["microdata.worldbank.org"],
    authentication: "none", data_categories: ["survey catalogue"],
    coverage: "About 160 economies", update_frequency: "Irregular, by country", rate_limit: "Not published",
    licence: "Catalogue is open. Survey data needs a free account", attribution: "World Bank Enterprise Surveys", integration: "connected",
    notes: "Only lists which surveys exist. The answers are in files that need a free account.",
  },
  {
    id: "sec_edgar", name: "SEC EDGAR", category: "Company finance", authority: "regulatory",
    official_url: "https://www.sec.gov/search-filings", api_endpoint: "https://data.sec.gov/api/xbrl/", hosts: ["data.sec.gov"],
    authentication: "none", data_categories: ["revenue", "net income", "operating income", "assets", "annual reports"],
    coverage: "Companies that file with the US regulator, including some foreign ones", update_frequency: "As filed", rate_limit: "10 requests a second",
    min_interval_ms: 120, licence: "US public domain", attribution: "U.S. Securities and Exchange Commission, EDGAR", integration: "connected",
    notes: "Asks automated tools to identify themselves. SEC_CONTACT_EMAIL is sent to the SEC only, if it is set.",
  },
  {
    id: "companies_house", name: "Companies House", category: "Company registration", authority: "regulatory",
    official_url: "https://developer.company-information.service.gov.uk", api_endpoint: "https://api.company-information.service.gov.uk/", hosts: ["api.company-information.service.gov.uk"],
    authentication: "free_key", key_setting: "COMPANIES_HOUSE_API_KEY", data_categories: ["registration status", "company number", "incorporation date"],
    coverage: "United Kingdom", update_frequency: "As filed", rate_limit: "600 requests every 5 minutes",
    licence: "Free to reuse, Companies House terms", attribution: "Companies House", integration: "needs_key",
    notes: "Refuses requests without a free key. Built from the documentation, and not tested against the real service.",
  },
  {
    id: "openalex", name: "OpenAlex", category: "Research", authority: "academic",
    official_url: "https://openalex.org", api_endpoint: "https://api.openalex.org/", hosts: ["api.openalex.org"],
    authentication: "none", key_setting: "OPENALEX_API_KEY", data_categories: ["academic papers"],
    coverage: "Worldwide", update_frequency: "Daily", rate_limit: "Small daily allowance shared by everyone on the same network address. A free key gives more",
    licence: "CC0", attribution: "OpenAlex", integration: "connected",
    notes: "Papers are listed by title, journal and date. Their findings are not read.",
  },
  {
    id: "gdelt", name: "GDELT", category: "News", authority: "news_discovery",
    official_url: "https://www.gdeltproject.org", api_endpoint: "https://api.gdeltproject.org/api/v2/doc/doc", hosts: ["api.gdeltproject.org"],
    authentication: "none", data_categories: ["news headlines"],
    coverage: "Worldwide", update_frequency: "Every 15 minutes", rate_limit: "One request every 5 seconds",
    min_interval_ms: 5_500, licence: "Free with attribution. Articles belong to their publishers", attribution: "The GDELT Project", integration: "connected",
    notes: "Slow (up to 17 seconds) and often busy. Headlines are leads to read, and are never used as proof.",
  },
  {
    id: "wikidata", name: "Wikidata", category: "Company identity", authority: "community",
    official_url: "https://www.wikidata.org", api_endpoint: "https://query.wikidata.org/sparql", hosts: ["www.wikidata.org", "query.wikidata.org"],
    authentication: "none", data_categories: ["company identity", "relationships", "identifiers"],
    coverage: "Worldwide", update_frequency: "Continuously, by volunteers", rate_limit: "About 200 requests a minute with a contact page",
    licence: "CC0", attribution: "Wikidata", integration: "connected",
    notes: "Used to identify companies. Never treated as proof of current financial figures.",
  },
  {
    id: "wikipedia", name: "Wikipedia", category: "Company identity", authority: "community",
    official_url: "https://en.wikipedia.org", api_endpoint: "https://en.wikipedia.org/w/api.php", hosts: ["en.wikipedia.org"],
    authentication: "none", data_categories: ["descriptions", "stated competitors"],
    coverage: "Worldwide", update_frequency: "Continuously, by volunteers", rate_limit: "About 200 requests a minute with a contact page",
    licence: "CC BY-SA 4.0", attribution: "Wikipedia contributors", integration: "connected",
    notes: "Sentences are quoted, so they can be checked.",
  },
  {
    id: "uae_fcsc", name: "UAE Federal Competitiveness and Statistics Centre", category: "UAE statistics", authority: "official",
    official_url: "https://fcsc.gov.ae", api_endpoint: null, hosts: [],
    authentication: "none", data_categories: ["UAE national statistics"],
    coverage: "United Arab Emirates", update_frequency: "Varies", rate_limit: "Not published",
    licence: "UAE open data licence", attribution: "FCSC", integration: "unavailable",
    notes: "Its websites refuse automated access (HTTP 403), and MarketMind does not work around blocks. UAE figures come from the IMF, World Bank, ILO and UN instead, which receive them from the UAE.",
  },
  {
    id: "dubai_pulse", name: "Dubai Pulse", category: "UAE statistics", authority: "official",
    official_url: "https://www.dubaipulse.gov.ae", api_endpoint: "https://api.dubaipulse.gov.ae/", hosts: [],
    authentication: "credentials", data_categories: ["Dubai open data"],
    coverage: "Dubai", update_frequency: "Varies", rate_limit: "Not published",
    licence: "Dubai open data licence", attribution: "Dubai Data", integration: "unavailable",
    notes: "The data service needs an approved account, and the website redirected to a general page instead of data.",
  },
];

const byId = new Map(SOURCES.map((source) => [source.id, source]));
const byHost = new Map(SOURCES.flatMap((source) => source.hosts.map((host): [string, SourceInfo] => [host, source])));

export const getSource = (id: SourceId): SourceInfo => byId.get(id)!;
export const sourceForHost = (host: string): SourceInfo | null => byHost.get(host) ?? null;

/** Settings are read when needed, because Cloudflare provides them per deployment. */
export const readSetting = (name: string): string | null => process.env[name]?.trim() || null;

export const isReady = ({ integration, key_setting }: SourceInfo): boolean =>
  integration === "connected" || (integration === "needs_key" && key_setting !== undefined && readSetting(key_setting) !== null);
