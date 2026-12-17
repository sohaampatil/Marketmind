/**
 * Questions that were new to the code when they were first asked. The answers were written down beforehand.
 * Only the first run of a set is a fair test. FRESH_1 led to fixes, so FRESH_2 was written to measure the result.
 * If the code is changed because of FRESH_2, a new set is needed.
 */
import { company, country } from "./questions.mjs";

export const FRESH_1 = [
  company("What was Microsoft's revenue in fiscal 2024?", "Microsoft", "revenue", "2024", 245.122e9, "USD", "Microsoft press release, 30 July 2024"),
  company("How much net income did Microsoft make in 2024?", "Microsoft", "net_income", "2024", 88.136e9, "USD", "Microsoft press release, 30 July 2024"),
  company("What was the revenue of Costco in fiscal 2024?", "Costco", "revenue", "2024", 254.5e9, "USD", "Costco press release, 26 September 2024"),
  company("What was Costco's net income in 2024?", "Costco", "net_income", "2024", 7.367e9, "USD", "Costco press release, 26 September 2024"),
  company("What was McDonald's revenue in 2023?", "McDonald's", "revenue", "2023", 25.4937e9, "USD", "McDonald's press release, 5 February 2024"),
  company("What was the net income of McDonald's in 2023?", "McDonald's", "net_income", "2023", 8.4688e9, "USD", "McDonald's press release, 5 February 2024"),
  company("What was the revenue of Intel in 2023?", "Intel", "revenue", "2023", 54.2e9, "USD", "Intel press release, 25 January 2024"),
  company("What was Intel's net income in 2023?", "Intel", "net_income", "2023", 1.689e9, "USD", "MarketScreener report of Intel's results"),
  company("What was the revenue of Spotify in 2023?", "Spotify", "revenue", "2023", 13.25e9, "EUR", "Talkers, 7 February 2024"),

  country("What was inflation in France in 2023?", "France", "inflation", "2023", 4.9, "INSEE, national index"),
  country("What was the inflation rate in South Korea in 2023?", "South Korea", "inflation", "2023", 3.6, "Statistics Korea, 29 December 2023"),
  country("What was the population of Canada in 2023?", "Canada", "population", "2023", 40.098e6, "Statistics Canada, 1 July 2023"),
  country("How fast did the economy of Vietnam grow in 2023?", "Vietnam", "gdp_growth", "2023", 5.05, "General Statistics Office of Vietnam"),
  country("What was inflation in Vietnam in 2023?", "Vietnam", "inflation", "2023", 3.25, "General Statistics Office of Vietnam"),
  country("What was inflation in Saudi Arabia in 2023?", "Saudi Arabia", "inflation", "2023", 2.3, "GASTAT, annual average 2023"),
  country("How much did the economy of Brazil grow in 2023?", "Brazil", "gdp_growth", "2023", 3.2, "IBGE, revised national accounts"),

  ...[
    { claim: "Microsoft had revenue of $245.1 billion in fiscal 2024" },
    { claim: "McDonald's net income was $8.47 billion in 2023" },
    { claim: "Inflation in France was 4.9% in 2023" },
    { claim: "The economy of Vietnam grew 5.05% in 2023" },
  ].map((item) => ({ category: "true_claims", question: item.claim, ...item })),

  ...[
    { claim: "Intel had revenue of $63.1 billion in 2023" },
    { claim: "Costco's net income was $17.4 billion in fiscal 2024" },
    { claim: "Inflation in South Korea was 6.3% in 2023" },
    { claim: "Canada had a population of 45 million in 2023" },
    { claim: "Microsoft's revenue fell 16% in fiscal 2024" },
    { claim: "Heineken competes with Siemens" },
    { claim: "Sephora has a 40% share of the beauty market in France" },
  ].map((item) => ({ category: "false_claims", question: item.claim, ...item })),

  ...[
    ["Domino's", ["Pizza Hut", "Papa John", "Little Caesars", "Telepizza", "Papa Murphy"]],
    ["Sephora", ["Ulta", "Douglas", "Nocib", "Marionnaud", "Body Shop", "Boots", "Space NK", "MAC"]],
    ["Heineken", ["AB InBev", "Anheuser", "Carlsberg", "Molson", "Diageo", "Asahi", "Kirin"]],
    ["Siemens", ["General Electric", "GE ", "ABB", "Schneider", "Hitachi", "Alstom", "Mitsubishi", "Honeywell", "Philips", "Emerson", "Rockwell"]],
    ["Lego", ["Mattel", "Hasbro", "Mega", "Playmobil", "Cobi", "K'Nex", "Bandai"]],
    ["Hilton", ["Marriott", "Hyatt", "InterContinental", "IHG", "Accor", "Wyndham", "Choice Hotels", "Best Western"]],
    ["Adobe", ["Canva", "Figma", "Corel", "Autodesk", "Affinity", "Serif", "Salesforce", "Microsoft", "Quark"]],
    ["Nestlé", ["Unilever", "Danone", "Mondelez", "Mars", "Kraft", "PepsiCo", "Hershey", "Ferrero", "General Mills", "Procter"]],
  ].map(([name, expected]) => ({ category: "competitors", question: `Who are the competitors of ${name}?`, name, expected })),

  ...[
    ["What is the market share of Sephora in France?", "Market share"],
    ["How many subscribers does Spotify have?", "Customer and user numbers"],
    ["What do customers think of Hilton?", "Customer opinion"],
    ["How big is the coffee shop market in Saudi Arabia?", "Market size"],
    ["How much does Adobe charge for Photoshop?", "Prices"],
    ["What was the revenue of Zomblewick Textiles in 2023?", "Zomblewick Textiles"],
  ].map(([question, item]) => ({ category: "unanswerable", question, item })),
];

export const FRESH_2 = [
  company("What was Disney's revenue in fiscal 2024?", "Disney", "revenue", "2024", 91.361e9, "USD", "Walt Disney press release, 14 November 2024"),
  company("How much did Boeing take in revenue in 2023?", "Boeing", "revenue", "2023", 77.794e9, "USD", "Boeing press release, 31 January 2024"),
  company("What was Boeing's net loss in 2023?", "Boeing", "net_income", "2023", -2.222e9, "USD", "MarketScreener report of Boeing's results"),
  company("What was the revenue of UPS in 2023?", "UPS", "revenue", "2023", 91.0e9, "USD", "UPS press release, 30 January 2024"),
  company("How much revenue did Uber make in 2023?", "Uber", "revenue", "2023", 37.281e9, "USD", "Uber press release, 7 February 2024"),
  company("What was Uber's net income for 2023?", "Uber", "net_income", "2023", 1.887e9, "USD", "Uber press release, 7 February 2024"),
  company("What was the revenue of Toyota in fiscal 2024?", "Toyota", "revenue", "2024", 45.095e12, "JPY", "Toyota press release, 8 May 2024"),
  company("What was Target's total revenue in fiscal 2023?", "Target", "revenue", "2023", 107.4e9, "USD", "Target press release, 5 March 2024"),
  company("What was Target's net income in fiscal 2023?", "Target", "net_income", "2023", 4.138e9, "USD", "Target press release, 5 March 2024"),

  country("What was inflation in Italy in 2023?", "Italy", "inflation", "2023", 5.7, "Istat, national index"),
  country("How high was inflation in the Philippines in 2023?", "Philippines", "inflation", "2023", 6.0, "Philippine Department of Finance"),
  country("What was the GDP growth of the Philippines in 2023?", "Philippines", "gdp_growth", "2023", 5.5, "Philippine Statistics Authority, revised"),
  country("How much did Indonesia's economy grow in 2023?", "Indonesia", "gdp_growth", "2023", 5.05, "BPS Statistics Indonesia"),
  country("What was the inflation rate in Poland in 2023?", "Poland", "inflation", "2023", 11.4, "Statistics Poland, 15 January 2024"),
  country("What was Mexico's economic growth in 2023?", "Mexico", "gdp_growth", "2023", 3.2, "INEGI, 22 February 2024"),
  country("How many people lived in South Africa in 2023?", "South Africa", "population", "2023", 62.17e6, "Statistics South Africa, 2024 series"),

  ...[
    { claim: "Uber made a net profit of $1.9 billion in 2023" },
    { claim: "Disney's revenue was $91.4 billion in fiscal 2024" },
    { claim: "Italy had inflation of 5.7% in 2023" },
    { claim: "Indonesia's economy grew 5.05% in 2023" },
  ].map((item) => ({ category: "true_claims", question: item.claim, ...item })),

  ...[
    { claim: "Boeing made a net profit of $2.2 billion in 2023" },
    { claim: "UPS had revenue of $100.3 billion in 2023" },
    { claim: "Inflation in Poland was 14.4% in 2023" },
    { claim: "Mexico's economy shrank 3.2% in 2023" },
    { claim: "South Africa had a population of 71 million in 2023" },
    { claim: "Boeing competes with Nestlé" },
    { claim: "Most people in Italy prefer Barilla pasta" },
  ].map((item) => ({ category: "false_claims", question: item.claim, ...item })),

  ...[
    ["Puma", ["Nike", "Adidas", "Under Armour", "Reebok", "New Balance", "Asics", "Skechers", "Fila", "Umbro"]],
    ["Unilever", ["Procter", "P&G", "Nestl", "L'Or", "Colgate", "Reckitt", "Henkel", "Johnson", "Kao", "Danone", "Kraft", "Mondelez"]],
    ["Caterpillar", ["Komatsu", "Deere", "Volvo", "Hitachi", "Liebherr", "JCB", "CNH", "Case", "Cummins", "Terex"]],
    ["Vodafone", ["O2", "EE", "BT", "Three", "Orange", "Telef", "Deutsche Telekom", "T-Mobile", "Airtel", "Jio", "Virgin Media"]],
    ["Burger King", ["McDonald", "Wendy", "KFC", "Subway", "Five Guys", "Jack in the Box", "Carl's", "Hardee", "Whataburger", "Sonic", "Taco Bell"]],
    ["Canon", ["Nikon", "Sony", "Epson", "HP", "Hewlett", "Xerox", "Ricoh", "Fujifilm", "Panasonic", "Brother", "Kyocera", "Konica", "Olympus"]],
    ["eBay", ["Amazon", "Etsy", "Alibaba", "Walmart", "Mercado", "Craigslist", "Allegro", "Rakuten", "Vinted", "Shopify", "AliExpress", "Taobao", "Temu"]],
    ["L'Oréal", ["Est", "Unilever", "Procter", "Shiseido", "Coty", "Revlon", "LVMH", "Beiersdorf", "Avon", "Clarins", "Henkel"]],
  ].map(([name, expected]) => ({ category: "competitors", question: `Who are the main competitors of ${name}?`, name, expected })),

  ...[
    ["What share of the burger market does Burger King have?", "Market share"],
    ["How many customers does Vodafone have?", "Customer and user numbers"],
    ["Is Puma popular with customers? What do reviews say?", "Customer opinion"],
    ["What is the size of the sportswear market in Italy?", "Market size"],
    ["How expensive is a Canon camera?", "Prices"],
    ["What was the profit of Glimmerwick Foods in 2022?", "Glimmerwick Foods"],
  ].map(([question, item]) => ({ category: "unanswerable", question, item })),
];
