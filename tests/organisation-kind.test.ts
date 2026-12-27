import { describe, expect, it } from "vitest";
import { notABusiness, whatItIs } from "../src/utils/organisation-kind";

// Regression: on staging (21 December 2026) the UK telecoms market listed Reuters first and Ofcom sixth, because
// Wikidata places both in "telecommunications industry". The descriptions below are the ones in that answer,
// benchmark/validation/runs/2026-12-21T09-37-32-266Z/raw/market-telecom-gb-first.json.
describe("organisations that are not businesses in a market", () => {
  it("leaves out a regulator and a news agency from telecoms", () => {
    expect(notABusiness("British government agency", "telecommunications")).toBe("a government body or regulator");
    expect(notABusiness("international news agency", "telecommunications")).toBe("a news organisation");
  });

  it("keeps the telecoms companies from the same answer", () => {
    for (const description of [
      "British multinational telecommunications company",
      "British multinational telecommunications services company",
      "British cable and telecommunications company",
      "global brand name owned by the Spanish telecommunications company Telefónica",
      "British telecommunications company",
      "mobile network operator",
      "multinational telecommunications and data centre services company",
      "British multinational branded venture capital conglomerate",
    ]) {
      expect(notABusiness(description, "telecommunications")).toBeNull();
    }
  });

  it("keeps a news agency in a media market, an airport in an airports market, and a university in education", () => {
    expect(notABusiness("international news agency", "media")).toBeNull();
    expect(notABusiness("international airport serving Warsaw", "airports")).toBeNull();
    expect(notABusiness("private university in Dubai", "higher education")).toBeNull();
  });

  it("leaves out airports, associations and unions as competitors of an airline", () => {
    expect(notABusiness("international airport serving Warsaw", "airline")).toBe("an airport");
    expect(notABusiness("trade association of European airlines", "airline")).toBe("an association, foundation or union");
    expect(notABusiness("labour union of pilots", "airline")).toBe("an association, foundation or union");
    // A company that runs airports is a business.
    expect(notABusiness("airport operator in Saudi Arabia", "airline")).toBeNull();
    // An airline is described by where it is based, which can name an airport.
    expect(notABusiness("low-cost airline", "airline")).toBeNull();
  });

  it("keeps a company whose description has no kind of organisation", () => {
    expect(notABusiness(null, "telecommunications")).toBeNull();
    expect(notABusiness("Saudi telecommunications company", "telecommunications")).toBeNull();
  });
});

describe("reading what an organisation is, not what it has", () => {
  // Recorded 2026-12-26: Luxair was left out of Lufthansa's competitors as "an airport".
  it("does not take an airline whose description names its hub airport for an airport", () => {
    expect(whatItIs("flag carrier of Luxembourg with its headquarters and hub at Luxembourg Airport")).toBe("flag carrier of Luxembourg");
    expect(notABusiness("flag carrier of Luxembourg with its headquarters and hub at Luxembourg Airport", "airline")).toBeNull();
    expect(notABusiness("airline based at Budapest Ferenc Liszt International Airport", "airline")).toBeNull();
    expect(notABusiness("airport in Fuhlsbüttel, Hamburg, Germany", "airline")).toBe("an airport");
  });
});
