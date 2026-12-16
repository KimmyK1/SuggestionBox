import { describe, expect, it } from "vitest";
import { departments } from "@/config/app";
import { departmentOf, hasDepartment, isDepartmentKey } from "./departments";

describe("departments", () => {
  it("finds a listed department", () => {
    expect(departmentOf("parkavdelningen")).toEqual({ key: "parkavdelningen", other: false });
  });
  it("marks Annat as other", () => {
    expect(departmentOf("annat").other).toBe(true);
  });
  it("falls back to the first entry for an empty or unknown key", () => {
    expect(departmentOf(null).key).toBe(departments[0].key);
    expect(departmentOf("removed_department").key).toBe(departments[0].key);
  });
  it("keeps a department from Skickad till ungdomsrådet on", () => {
    expect(hasDepartment("new")).toBe(false);
    expect(hasDepartment("under_review")).toBe(false);
    for (const s of ["sent_to_council", "accepted", "planned", "done", "not_now"]) expect(hasDepartment(s)).toBe(true);
  });
  it("uses keys the database accepts", () => {
    for (const d of departments) expect(d.key).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
    expect(isDepartmentKey("parkavdelningen")).toBe(true);
    expect(isDepartmentKey("Park")).toBe(false);
  });
});
