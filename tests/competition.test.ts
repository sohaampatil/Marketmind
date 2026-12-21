import { describe, expect, it } from "vitest";
import { activities, mentionsName, namedRivals, ownerText, sameGroup, saysItCompetes } from "../src/utils/competition";

const rivals = (text: string) => [...namedRivals(text).keys()];

describe("reading competitors from text", () => {
  it("finds the names next to words about competing", () => {
    expect(rivals("Swiggy competes primarily with Zomato in food delivery.")).toEqual(["Zomato"]);
    expect(rivals("Instamart ranks behind competitors Blinkit and Zepto in market share.")).toEqual(["Blinkit", "Zepto"]);
    expect(rivals("In 2025, Boeing outpaced its main rival Airbus.")).toEqual(["Airbus"]);
    expect(rivals("Airbus hired engineers to beat its rival Boeing.")).toEqual(["Boeing"]);
    expect(rivals("It could not compete with luxury brands such as Mercedes-Benz, BMW, and Jaguar.")).toEqual(["Mercedes-Benz", "BMW", "Jaguar"]);
    expect(rivals("It followed the model adopted by Tesla and other EV competitors.")).toEqual(["Tesla"]);
  });

  it("ignores names that are there for another reason", () => {
    for (const text of [
      "Amazon had a deep strategic partnership with Anthropic, OpenAI's competitor.",
      "In 2016, Myntra acquired their rival Jabong.com.",
      "It bought the assets of its one-time rival 3dfx.",
      "The new owners ended the relationship with CP+B and hired rival firm McGarryBowen to create a new campaign.",
      "Toyota invested in competing ride-hailing service Uber's self-driving division.",
      "The Competition Commission of India fined Google.",
      "Toyota competes in the Dakar Rally.",
    ]) expect(rivals(text), text).toEqual([]);
  });

  it("checks who the words are about", () => {
    expect(saysItCompetes("Skechers grew to compete with Nike.", "Skechers", "Nike")).toBe("clear");
    expect(saysItCompetes("This let them compete with Nike. In 1998, Adidas sued.", "Adidas", "Nike")).toBe("likely");
    expect(saysItCompetes("Walmart used the robots to compete with Amazon.", "Robo", "Amazon")).toBeNull();
    expect(saysItCompetes("Alibaba wants to compete with Amazon, eBay.", "eBay", "Amazon")).toBeNull();
  });

  // Regression: on staging (21 December 2026) Drive.ai was listed as Grab's competitor with high confidence. The search
  // snippet, recorded in benchmark/validation/runs/2026-12-21T09-37-32-266Z, is a headline from its list of references,
  // and in it Grab is Uber's rival.
  it("does not read a headline in a list of references as the article saying who competes", () => {
    const snippet = `(September 28, 2017). "Robocar Startup Drive.ai Gets Backing From Uber Rival Grab, Plans Singapore Move". Forbes. "Drive.at to offer Uber-like service with`;
    expect(saysItCompetes(snippet, "Drive.ai", "Grab")).toBeNull();
    // The same headline, with its opening cut off by the search snippet.
    expect(saysItCompetes(`Backing From Uber Rival Grab, Plans Singapore Move". Forbes. Retrieved 2018.`, "Drive.ai", "Grab")).toBeNull();
  });

  it("credits 'X rival Y' to X, not to the article's subject", () => {
    expect(saysItCompetes("Drive.ai is backed by Uber rival Grab.", "Drive.ai", "Grab")).toBeNull();
    expect(saysItCompetes("In 2018, the startup raised money from Uber's rival Grab.", "Lyft Labs", "Grab")).toBeNull();
    // Still competitors: the rivalry is the subject's own.
    expect(saysItCompetes("Gojek's rival Grab expanded in Jakarta.", "Gojek", "Grab")).toBe("clear");
    // Not thrown away; "likely" because this sentence does not name Gojek (unchanged rule).
    expect(saysItCompetes("Its main rival Grab expanded in Jakarta. Gojek grew.", "Gojek", "Grab")).toBe("likely");
    expect(saysItCompetes("Gojek competes with Grab in Indonesia.", "Gojek", "Grab")).toBe("clear");
  });

  it("compares what companies do, who owns them and their names", () => {
    expect(activities("an online food ordering and delivery company")).toContain("food delivery");
    expect(ownerText("It is owned by Eternal Limited, an Indian company.")).toBe("Eternal Limited");
    expect(mentionsName("Their target is growth", "Target")).toBe(false);
    const ikea = { name: "IKEA", intro: "IKEA is a furniture store." };
    expect(sameGroup(ikea, { name: "INGKA", intro: "INGKA is a holding company that controls most IKEA stores." })).toBe(true);
    expect(sameGroup(ikea, { name: "JYSK", intro: "JYSK is a Danish furniture store." })).toBe(false);
  });
});

describe("mentionsName gives the same answers as the pattern it replaced", () => {
  // The old way: a pattern for each name. It was slow to build, so it was replaced, and must agree everywhere.
  const oldWay = (text: string, name: string) => {
    const short = name.replace(/,? (?:Inc|Ltd|Limited|Corporation|Company|Group|Holdings|plc|LLC|AG|SE)\.?$/i, "").trim();
    const escaped = short.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return short.length >= 3 && new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(text);
  };
  const names = ["Target", "Air India", "C++ Labs", "A.P. Møller", "Nestlé", "BT Group", "Vodafone Group plc", "3M", "Ab", "Zoom", "Zoom Inc.", "Société Générale", "東京電力", "Coca-Cola", "𝒜lpha"];
  const texts = [
    "Target competes with Walmart.", "Their target is growth.", "Targets and Target.", "Air Indian and Air India.", "Air India's rival",
    "uses C++ Labs tools", "C++ Labsx", "A.P. Møller-Maersk", "Nestlés", "Nestlé.", "BT Consumer", "BT", "3M3M 3M", "Ab Ab",
    "Zoom Video", "ZoomZoom", "xZoom", "Société Générale", "東京電力ホールディングス", "(Coca-Cola)", "1Coca-Cola", "𝒜lpha and 𝒜𝒜lpha", "Zoom𝒜", "𝒜Zoom", "",
  ];
  it.each(names)("%s", (name) => {
    for (const text of texts) expect([text, mentionsName(text, name)]).toEqual([text, oldWay(text, name)]);
  });
});
