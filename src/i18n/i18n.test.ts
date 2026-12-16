import { describe, expect, it } from "vitest";
import sv from "./sv.json";
import en from "./en.json";

/*
 * Translations pass (brief 10 point 12, plan C12): every string exists in both languages, with the same lists and
 * the same {placeholders}, and none is empty.
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function flatten(value: Json, path = "", out = new Map<string, Json>()): Map<string, Json> {
  if (Array.isArray(value)) {
    out.set(`${path}[]`, value.length);
    value.forEach((v, i) => flatten(v, `${path}[${i}]`, out));
  } else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) flatten(v, path ? `${path}.${k}` : k, out);
  } else {
    out.set(path, value);
  }
  return out;
}

const placeholders = (text: string) => [...text.matchAll(/\{([a-zA-Z]+)\}/g)].map((m) => m[1]).sort();

const svFlat = flatten(sv as Json);
const enFlat = flatten(en as Json);

describe("translations", () => {
  it("Swedish and English have the same keys", () => {
    const onlySv = [...svFlat.keys()].filter((k) => !enFlat.has(k));
    const onlyEn = [...enFlat.keys()].filter((k) => !svFlat.has(k));
    expect({ onlySv, onlyEn }).toEqual({ onlySv: [], onlyEn: [] });
  });

  it("lists have the same length in both languages", () => {
    const different = [...svFlat.entries()].filter(([k, v]) => k.endsWith("[]") && enFlat.get(k) !== v).map(([k]) => k);
    expect(different).toEqual([]);
  });

  it("every text uses the same placeholders in both languages", () => {
    const different = [...svFlat.entries()]
      .filter(([k, v]) => typeof v === "string" && typeof enFlat.get(k) === "string")
      .filter(([k, v]) => placeholders(v as string).join() !== placeholders(enFlat.get(k) as string).join())
      .map(([k]) => k);
    expect(different).toEqual([]);
  });

  it("no text is empty", () => {
    const empty = [...svFlat.entries(), ...enFlat.entries()].filter(([, v]) => typeof v === "string" && v.trim() === "").map(([k]) => k);
    expect(empty).toEqual([]);
  });

  it("plural texts come in pairs", () => {
    for (const flat of [svFlat, enFlat]) {
      for (const key of flat.keys()) {
        if (key.endsWith("_one")) expect(flat.has(key.replace(/_one$/, "_other")), key).toBe(true);
      }
    }
  });
});
