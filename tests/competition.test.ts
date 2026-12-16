import { describe, expect, it } from "vitest";
import { activities, mentionsName, namedRivals, ownerText, sameGroup, saysItCompetes } from "../src/utils/competition";

const rivals = (text: string) => [...namedRivals(text).keys()];

describe("reading competitors from text", () => {
  it("finds the names next to words about competing", () => {
    expect(rivals("Swiggy competes primarily with Zomato in food delivery.")).toEqual(["Zomato"]);
    expect(rivals("Instamart ranks behind competitors Blinkit and Zepto in market share.")).toEqual(["Blinkit", "Zepto"]);
    expect(rivals("In 2025, Boeing outpaced its main rival Airbus.")).toEqual(["Airbus"]);
    expect(rivals("It could not compete with luxury brands such as Mercedes-Benz, BMW, and Jaguar.")).toEqual(["Mercedes-Benz", "BMW", "Jaguar"]);
    expect(rivals("It followed the model adopted by Tesla and other EV competitors.")).toEqual(["Tesla"]);
  });

  it("ignores names that are there for another reason", () => {
    for (const text of [
      "Amazon had a deep strategic partnership with Anthropic, OpenAI's competitor.",
      "In 2016, Myntra acquired their rival Jabong.com.",
      "It bought the assets of its one-time rival 3dfx.",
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

  it("compares what companies do, who owns them and their names", () => {
    expect(activities("an online food ordering and delivery company")).toContain("food delivery");
    expect(ownerText("It is owned by Eternal Limited, an Indian company.")).toBe("Eternal Limited");
    expect(mentionsName("Their target is growth", "Target")).toBe(false);
    const ikea = { name: "IKEA", intro: "IKEA is a furniture store." };
    expect(sameGroup(ikea, { name: "INGKA", intro: "INGKA is a holding company that controls most IKEA stores." })).toBe(true);
    expect(sameGroup(ikea, { name: "JYSK", intro: "JYSK is a Danish furniture store." })).toBe(false);
  });
});
