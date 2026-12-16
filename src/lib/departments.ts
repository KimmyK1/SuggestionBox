import { departments, departmentStatuses, type Status } from "@/config/app";

/*
 * Who handles an idea (phase 15). The database stores a key from the config list; an empty value, or a key that
 * is no longer in the list, shows as the first entry (Ungdomsrådet).
 */

export type Department = { key: string; other: boolean };

export function departmentOf(key: string | null | undefined): Department {
  const found = departments.find((d) => d.key === key) ?? departments[0];
  return { key: found.key, other: Boolean(found.other) };
}

/** True when the status keeps a department (Skickad till ungdomsrådet and later). */
export function hasDepartment(status: string): status is Status {
  return (departmentStatuses as readonly string[]).includes(status);
}

/** True when the key is in the config list. */
export function isDepartmentKey(key: string): boolean {
  return departments.some((d) => d.key === key);
}
