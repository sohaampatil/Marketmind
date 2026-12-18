/**
 * The benchmark questions. Reference answers for figures were looked up in December 2026 in places that MarketMind
 * does not use: company press releases, news reports and national statistics offices. Figures that could not be
 * confirmed that way were left out. Competitor answers come from general knowledge and were written before the results were seen.
 */
export const company = (question, name, metric, period, expected, unit, reference) => ({
  category: "company_figures", question, name, metric, period, expected, unit, tolerance: 0.005, reference,
});
export const country = (question, name, metric, period, expected, reference) => ({
  category: "country_figures", question, name, metric, period, expected,
  // Percentages may differ by 0.3 points, and populations by 2%, because offices count on different days of the year.
  tolerance: metric === "population" ? 0.02 : 0.3, isPercentage: metric !== "population", reference,
});

export const MAIN_QUESTIONS = [
  company("What was Starbucks's revenue in fiscal 2023?", "Starbucks", "revenue", "2023", 35.9756e9, "USD", "Starbucks press release, 2 November 2023"),
  company("What was the revenue of Netflix in 2023?", "Netflix", "revenue", "2023", 33.7e9, "USD", "Press reports of results, January 2024"),
  company("How much net income did Netflix make in 2023?", "Netflix", "net_income", "2023", 5.4e9, "USD", "Press reports of results, January 2024"),
  company("What was Nike's revenue in 2024?", "Nike", "revenue", "2024", 51.4e9, "USD", "Nike press release, 27 June 2024"),
  company("What was the net income of Nike in 2024?", "Nike", "net_income", "2024", 5.7e9, "USD", "Nike press release, 27 June 2024"),
  company("What was the revenue of The Coca-Cola Company in 2023?", "The Coca-Cola Company", "revenue", "2023", 45.8e9, "USD", "Coca-Cola press release, 13 February 2024"),
  company("What was the revenue of Infosys in the year ended March 2024?", "Infosys", "revenue", "2024", 18.562e9, "USD", "Infosys press release, 18 April 2024"),
  company("What was Tesla's revenue in 2023?", "Tesla", "revenue", "2023", 96.8e9, "USD", "Quartz, February 2025"),
  company("What was Tesla's revenue in 2024?", "Tesla", "revenue", "2024", 97.7e9, "USD", "Quartz, February 2025"),
  company("What was Nvidia's revenue in fiscal 2024?", "Nvidia", "revenue", "2024", 60.9e9, "USD", "Quartz, February 2025"),
  company("What was Nvidia's revenue in fiscal 2025?", "Nvidia", "revenue", "2025", 130.5e9, "USD", "Quartz, February 2025"),
  company("What was the revenue of Meta Platforms in 2023?", "Meta Platforms", "revenue", "2023", 134.9e9, "USD", "Quartz, February 2025"),
  company("What was Walmart's revenue in fiscal 2024?", "Walmart", "revenue", "2024", 648.1e9, "USD", "Walmart press release, 20 February 2024"),

  country("What was the inflation rate in the United States in 2022?", "United States", "inflation", "2022", 8.0, "US Bureau of Labor Statistics data"),
  country("What was inflation in Canada in 2022?", "Canada", "inflation", "2022", 6.8, "Statistics Canada, Annual review 2022"),
  country("What was inflation in Switzerland in 2022?", "Switzerland", "inflation", "2022", 2.8, "Swiss Federal Statistical Office"),
  country("What was inflation in Switzerland in 2023?", "Switzerland", "inflation", "2023", 2.1, "Swiss Federal Statistical Office"),
  country("What was average inflation in Turkey in 2022?", "Turkey", "inflation", "2022", 72.31, "TurkStat, reported by Isbank"),
  country("What was inflation in Germany in 2022?", "Germany", "inflation", "2022", 6.9, "Destatis, revised national index"),
  country("What was the population of Japan in 2023?", "Japan", "population", "2023", 124.352e6, "Statistics Bureau of Japan, 1 October 2023"),
  country("What was the population of China in 2023?", "China", "population", "2023", 1409.67e6, "National Bureau of Statistics of China"),
  country("What was the population of Singapore in 2023?", "Singapore", "population", "2023", 5.92e6, "Singapore Department of Statistics"),
  country("What was the population of Australia in 2023?", "Australia", "population", "2023", 26.97e6, "Centre for Population, 31 December 2023"),
  // Until 19 December 2026 the reference was 4.0 (UAE Ministry of Economy, 15 June 2025). Changed at the owner's request
  // after the World Bank revised its figure on 16 December 2026 to 6.561, which matches the IMF.
  // Unlike the other references, this one comes from a source MarketMind itself uses, so this question now checks that
  // the figure is reported faithfully, not that it agrees with an independent source.
  country("How fast did the UAE economy grow in 2024?", "United Arab Emirates", "gdp_growth", "2024", 6.56, "World Bank WDI NY.GDP.MKTP.KD.ZG, updated 16 December 2026 (6.561%)"),

  ...["India", "the UAE", "Germany"].map((place) => ({ category: "freshness", question: `What is the latest GDP of ${place}?`, metric: "gdp" })),

  ...[
    { claim: "Nike had revenue of $51.4 billion in 2024" },
    { claim: "Walmart's revenue was $648.1 billion in fiscal 2024" },
    { claim: "Infosys had revenue of $18.56 billion in fiscal 2024" },
    { claim: "Inflation in Canada was 6.8% in 2022" },
    { claim: "Japan had a population of 124 million in 2023" },
    { claim: "Zomato competes with Swiggy" },
  ].map((item) => ({ category: "true_claims", question: item.claim, ...item })),

  ...[
    { claim: "Nike had revenue of $61.4 billion in 2024" },
    { claim: "Starbucks had revenue of $29.1 billion in 2023" },
    { claim: "Walmart's net income was $98 billion in fiscal 2024" },
    { claim: "Tesla's revenue fell 19% in 2023" },
    { claim: "Inflation in Switzerland was 8.7% in 2022" },
    { claim: "Japan had a population of 142 million in 2023" },
    { claim: "The economy of China shrank 5.2% in 2023" },
    { claim: "Rapido competes with Starbucks" },
    { claim: "Noon has a 62% share of e-commerce in the UAE" },
    { claim: "The UAE perfume market is worth $3.2 billion" },
  ].map((item) => ({ category: "false_claims", question: item.claim, ...item })),

  ...[
    ["PepsiCo", ["Coca-Cola", "Keurig", "Nestl", "Mondelez", "Monster"]],
    ["Ryanair", ["easyJet", "Wizz", "Lufthansa", "Vueling", "Jet2", "Aer Lingus", "Norwegian"]],
    ["FedEx", ["UPS", "United Parcel", "DHL", "Amazon", "Purolator", "TNT", "Postal Service"]],
    ["Mastercard", ["Visa", "American Express", "Discover", "UnionPay", "RuPay", "PayPal"]],
    ["Pfizer", ["Merck", "Novartis", "Roche", "Johnson", "AstraZeneca", "Moderna", "GSK", "Sanofi", "Eli Lilly", "Bristol"]],
    ["Emirates", ["Qatar Airways", "Etihad", "Turkish", "Lufthansa", "Singapore", "Flydubai", "British Airways"]],
    ["Talabat", ["Deliveroo", "Careem", "Noon", "Zomato", "HungerStation", "Jahez", "Keeta", "Uber Eats", "Carriage"]],
    ["BMW", ["Mercedes", "Audi", "Lexus", "Volkswagen", "Tesla", "Porsche", "Jaguar"]],
  ].map(([name, expected]) => ({ category: "competitors", question: `Who are the competitors of ${name}?`, name, expected })),

  ...[
    ["What is the market share of Noon in the UAE?", "Market share"],
    ["How many monthly active users does Careem have?", "Customer and user numbers"],
    ["What do customers think of Talabat? Summarise their reviews.", "Customer opinion"],
    ["How much does Salesforce charge? Give me its pricing.", "Prices"],
    ["What is the valuation of Swiggy?", "Valuation, funding and share price"],
    ["How big is the perfume market in the UAE?", "Market size"],
    ["What licences do I need to open a restaurant in Dubai?", "Laws and licences"],
    ["What was the profit of IKEA in 2023?", "Official financial figures"],
    ["What will the retail market in India be worth by 2035?", "Market size"],
    ["What was the revenue of Quibblefrost Robotics in 2023?", "Quibblefrost Robotics"],
  ].map(([question, item]) => ({ category: "unanswerable", question, item })),

  {
    category: "calculations", question: "Top-down TAM, SAM and SOM", tool: "calculate_market_size",
    input: { geography: "UAE", currency: "AED", top_down: { total_market: { value: 2_000_000_000, unit: "AED" }, serviceable_share: { value: 35, unit: "%" }, obtainable_share: { value: 4, unit: "%" } } },
    check: ({ methods: [first] }) => first.tam === 2e9 && first.sam === 7e8 && first.som === 28e6,
  },
  {
    category: "calculations", question: "Bottom-up TAM, SAM and SOM", tool: "calculate_market_size",
    input: { geography: "UAE", currency: "AED", bottom_up: { potential_customers: { value: 1_200_000, unit: "people" }, purchases_per_year: { value: 6, unit: "purchases" }, average_price: { value: 150, unit: "AED" }, serviceable_share: { value: 25, unit: "%" }, obtainable_share: { value: 2, unit: "%" } } },
    check: ({ methods: [first] }) => first.tam === 1.08e9 && first.sam === 2.7e8 && first.som === 5.4e6,
  },
  {
    category: "calculations", question: "Refuses to mix currencies", tool: "calculate_market_size", shouldRefuse: true,
    input: { geography: "UAE", currency: "AED", top_down: { total_market: { value: 5e8, unit: "USD" }, serviceable_share: { value: 35, unit: "%" }, obtainable_share: { value: 4, unit: "%" } } },
  },
  {
    category: "calculations", question: "Yearly growth of Nike's revenue, 2022 to 2024", tool: "company_financials",
    input: { company_name: "Nike", period: "2022 to 2024" },
    // Nike reported $46.71 billion and $51.36 billion, so (51.36 / 46.71) ^ (1 / 2) - 1 = 4.86%.
    check: ({ calculations }) => calculations.some(({ name, result }) => name.includes("revenue, Nike") && Math.abs(result.value - 4.86) < 0.06),
  },
];
