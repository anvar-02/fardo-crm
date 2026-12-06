import { pool } from "./db.js";

export const PRICE_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;

// "1500" -> "1500.00", "1500.5" -> "1500.50". Работаем со строками, без дробных чисел.
export function money(value: string): string {
  const [integer, decimals = ""] = value.split(".");
  return `${integer.replace(/^0+(?=\d)/, "")}.${decimals.padEnd(2, "0")}`;
}

export function parseDate(raw: unknown, label: string): { value: string | null } | { error: string } {
  if (raw === null || raw === undefined || raw === "") return { value: null };
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return { error: `${label}: укажите дату` };
  }
  const date = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
    return { error: `${label}: такой даты не существует` };
  }
  return { value: raw };
}

export async function validManagerIds(raw: unknown): Promise<number[] | null> {
  if (!Array.isArray(raw)) return null;
  const ids = [...new Set(raw.map(Number))];
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
  if (ids.length === 0) return [];
  const result = await pool.query(
    "SELECT id FROM users WHERE id = ANY($1::int[]) AND role = 'manager' AND is_active",
    [ids]
  );
  return result.rows.length === ids.length ? ids : null;
}