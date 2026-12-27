/**
 * The staging validation set: 37 questions across industries, countries and kinds of research.
 * Each is asked twice by run.mjs: once as a first question, then again at once, to see the cached answer.
 *
 * overlap: the question is also in the 65-question benchmark, so its answer can be compared with
 * benchmark/investigation/final-pass-results-staging-2.json. Expected values come only from that benchmark.
 * Everything else is checked by rule (sources, citations, duplicates, ownership), and by a person.
 */
export const VALIDATION_QUESTIONS = [
  // Company facts: name search and facts (search_company), details (analyse_company).
  { id: "facts-unilever", category: "company_facts", tool: "search_company", args: { company_name: "Unilever" }, country: "GB", industry: "consumer goods" },
  { id: "facts-tata-motors", category: "company_facts", tool: "search_company", args: { company_name: "Tata Motors", country: "IN" }, country: "IN", industry: "automotive" },
  { id: "facts-samsung", category: "company_facts", tool: "search_company", args: { company_name: "Samsung Electronics" }, country: "KR", industry: "electronics" },
  { id: "facts-petrobras", category: "company_facts", tool: "search_company", args: { company_name: "Petrobras" }, country: "BR", industry: "oil and gas" },
  { id: "details-siemens", category: "company_details", tool: "analyse_company", args: { company_name: "Siemens", country: "DE" }, country: "DE", industry: "industrial" },
  { id: "details-woolworths", category: "company_details", tool: "analyse_company", args: { company_name: "Woolworths Group", country: "AU" }, country: "AU", industry: "retail" },
  { id: "details-aramco", category: "company_details", tool: "analyse_company", args: { company_name: "Saudi Aramco" }, country: "SA", industry: "oil and gas" },
  { id: "details-safaricom", category: "company_details", tool: "analyse_company", args: { company_name: "Safaricom" }, country: "KE", industry: "telecommunications" },

  // Competitor lists: category search, descriptions, traits, Wikipedia, ownership.
  { id: "rivals-lufthansa", category: "competitors", tool: "find_competitors", args: { company_name: "Lufthansa" }, country: "DE", industry: "airline" },
  { id: "rivals-tesco", category: "competitors", tool: "find_competitors", args: { company_name: "Tesco" }, country: "GB", industry: "retail" },
  { id: "rivals-unilever", category: "competitors", tool: "find_competitors", args: { company_name: "Unilever" }, country: "GB", industry: "consumer goods" },
  { id: "rivals-toyota", category: "competitors", tool: "find_competitors", args: { company_name: "Toyota" }, country: "JP", industry: "automotive" },
  { id: "rivals-spotify", category: "competitors", tool: "find_competitors", args: { company_name: "Spotify" }, country: "SE", industry: "music streaming" },
  { id: "rivals-grab", category: "competitors", tool: "find_competitors", args: { company_name: "Grab Holdings" }, country: "SG", industry: "ride hailing" },
  { id: "rivals-nestle", category: "competitors", tool: "find_competitors", args: { company_name: "Nestlé" }, country: "CH", industry: "food" },
  { id: "rivals-careem", category: "competitors", tool: "find_competitors", args: { company_name: "Careem" }, country: "AE", industry: "ride hailing" },
  { id: "rivals-shopify", category: "competitors", tool: "find_competitors", args: { company_name: "Shopify" }, country: "CA", industry: "e-commerce software" },
  { id: "rivals-heineken", category: "competitors", tool: "find_competitors", args: { company_name: "Heineken" }, country: "NL", industry: "brewing" },
  { id: "rivals-flipkart", category: "competitors", tool: "find_competitors", args: { company_name: "Flipkart" }, country: "IN", industry: "e-commerce" },
  // Walkers is a PepsiCo brand (through Frito-Lay): the ownership check should keep Lay's and PepsiCo out of its list.
  { id: "rivals-walkers", category: "competitors", tool: "find_competitors", args: { company_name: "Walkers", industry: "snack food" }, country: "GB", industry: "snack food" },
  { id: "rivals-emirates", category: "competitors", tool: "find_competitors", args: { company_name: "Emirates" }, country: "AE", industry: "airline", overlap: "Who are the competitors of Emirates?" },
  { id: "rivals-bmw", category: "competitors", tool: "find_competitors", args: { company_name: "BMW" }, country: "DE", industry: "automotive", overlap: "Who are the competitors of BMW?" },
  { id: "rivals-pepsico", category: "competitors", tool: "find_competitors", args: { company_name: "PepsiCo" }, country: "US", industry: "food and drink", overlap: "Who are the competitors of PepsiCo?" },
  { id: "rivals-fedex", category: "competitors", tool: "find_competitors", args: { company_name: "FedEx" }, country: "US", industry: "logistics", overlap: "Who are the competitors of FedEx?" },

  // Market research: category lists and descriptions (analyse_market), and the research tool.
  { id: "market-airline-ae", category: "market", tool: "analyse_market", args: { industry: "airline", country: "AE" }, country: "AE", industry: "airline" },
  { id: "market-software-de", category: "market", tool: "analyse_market", args: { industry: "software", country: "DE" }, country: "DE", industry: "software" },
  { id: "market-food-delivery-in", category: "market", tool: "analyse_market", args: { industry: "food delivery", country: "IN" }, country: "IN", industry: "food delivery" },
  { id: "market-telecom-gb", category: "market", tool: "analyse_market", args: { industry: "telecommunications", country: "GB" }, country: "GB", industry: "telecommunications" },
  { id: "market-retail-br", category: "market", tool: "analyse_market", args: { industry: "retail", country: "BR" }, country: "BR", industry: "retail" },
  { id: "research-ecommerce-id", category: "research", tool: "research_question", args: { question: "How big is the e-commerce market in Indonesia?", country: "ID", industry: "e-commerce" }, country: "ID", industry: "e-commerce" },
  { id: "research-vietnam-growth", category: "research", tool: "research_question", args: { question: "How fast did Vietnam's economy grow in 2023?", country: "VN" }, country: "VN", industry: null },
  { id: "research-spotify-rivals", category: "research", tool: "research_question", args: { question: "Who are Spotify's main competitors?", company: "Spotify" }, country: "SE", industry: "music streaming" },

  // Financial figures and comparisons.
  { id: "financials-microsoft", category: "financials", tool: "company_financials", args: { company_name: "Microsoft", period: "2023" }, country: "US", industry: "software" },
  { id: "financials-netflix", category: "financials", tool: "company_financials", args: { company_name: "Netflix", period: "2023" }, country: "US", industry: "streaming", overlap: "What was the revenue of Netflix in 2023?" },
  { id: "compare-uber-lyft", category: "comparison", tool: "compare_companies", args: { company_names: ["Uber", "Lyft"] }, country: "US", industry: "ride hailing" },
  { id: "report-ev-norway", category: "report", tool: "generate_research_report", args: { research_topic: "electric vehicles", country: "NO", report_type: "market" }, country: "NO", industry: "automotive" },
  { id: "claim-canada-inflation", category: "claims", tool: "verify_claims", args: { claims: [{ claim: "Inflation in Canada was 6.8% in 2022" }] }, country: "CA", industry: null, overlap: "Inflation in Canada was 6.8% in 2022" },
];
