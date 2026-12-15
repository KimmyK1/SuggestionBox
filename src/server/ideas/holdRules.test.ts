import { describe, expect, it } from "vitest";
import { findHoldRule } from "./holdRules";

/* Hold rules (brief 5.8, final QA): several formats of each kind, and ordinary ideas that must stay public. */

const held = (rule: string, texts: string[]) =>
  it.each(texts)(`holds %j as ${rule}`, (text) => expect(findHoldRule(text)).toBe(rule));

describe("phone numbers", () => {
  held("phone", [
    "Ring mig 0701234567",
    "ring 070-123 45 67",
    "070 123 45 67",
    "070-1234567",
    "0701 23 45 67",
    "073-123 45 67 efter skolan",
    "+46701234567",
    "+46 70 123 45 67",
    "+46 (0)70 123 45 67",
    "+46-70-123 45 67",
    "0046 70 123 45 67",
    "08-123 456 78",
    "08 123 456 78",
    "(08) 123 45 67",
    "08-12 34 56",
    "70 123 45 67",
    "Swish 0701234567 eller ring",
    "nr:0701234567",
    "０７０１２３４５６７",
    "+44 20 7946 0958",
    "07012​34567",
  ]);
});

describe("personnummer", () => {
  held("personnummer", [
    "050312-1234",
    "20050312-1234",
    "Mitt nummer är 200503121234 tror jag",
    "811218-9876",
    "8112189876",
    "19811218-9876",
    "811218+9876",
    "050372-1234",
    "050312 1234",
  ]);
});

describe("email addresses", () => {
  held("email", [
    "mejla anna@gmail.com",
    "anna.svensson@skola.stockholm.se",
    "kalle_99+test@hotmail.se",
    "anna(at)gmail.com",
    "anna [at] gmail [dot] com",
    "anna @ gmail.com",
    "anna@gmail . com",
    "ÅSA@exempel.se",
    "anna＠gmail.com",
  ]);
});

describe("links", () => {
  held("link", [
    "kolla https://example.com/x",
    "http://bromma.se",
    "www.instagram.com/brommaungdom",
    "WWW.Example.SE",
    "insta.se/namn",
    "discord.gg/abc123",
    "läs mer på bromma.nu",
    "tiktok.com/@namn",
    "sub.domain.example.org",
  ]);
});

describe("ordinary ideas stay public", () => {
  it.each([
    "Grillplats i parken",
    "Gratis gymtider för 13 till 17 år",
    "Öppet 18.00 till 22.00 på fredagar",
    "Fler bussar mellan 22 och 01 på helger",
    "Turnering 2026, max 16 lag, 5 mot 5",
    "Kvällsfotboll kl 19-21 i sporthallen",
    "100 kr i månaden för gymmet, t.ex. på fritis",
    "Vi är typ 30 st som vill, bl.a. jag och mina kompisar",
    "Öppna 06-08 innan skolan",
    "E-sport, osv. Det vore kul",
    "Padel 2 mot 2, 4 banor",
    "Bowla en gång i månaden",
    "Låt oss hänga @fritidsgården efter skolan",
    "Postnummer 168 50 Bromma",
    "Skatepark med 3 ramper och 1 bowl",
  ])("does not hold %j", (text) => expect(findHoldRule(text)).toBeNull());
});

describe("title and description", () => {
  it("checks both fields", () => {
    expect(findHoldRule("Filmkväll", "mejla mig på a@b.se")).toBe("email");
    expect(findHoldRule("Ring 0701234567", null)).toBe("phone");
  });
  it("never joins the end of the title and the start of the description into one number", () => {
    expect(findHoldRule("Turnering 2026", "08 lag")).toBeNull();
  });
  it("reports the first rule in the configured order", () => {
    expect(findHoldRule("050312-1234 och anna@gmail.com och www.x.se")).toBe("personnummer");
  });
});
