import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requirePasswordChanged, requireRole } from "../auth.js";
import { asyncHandler } from "../http.js";

interface Field {
  key: string; // имя поля в запросе
  column: string; // имя столбца в базе
  label: string;
  required: boolean;
  max: number;
}

function cleanString(
  raw: unknown,
  label: string,
  max: number,
  required: boolean
): { value: string } | { error: string } {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (required && !value) return { error: `Заполните поле: ${label}` };
  if (value.length > max) return { error: `${label}: не длиннее ${max} символов` };
  return { value };
}

function isDuplicate(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: string }).code === "23505"
  );
}

// Названия таблиц и столбцов берутся только из настроек ниже, а не из запроса,
// поэтому подстановка их в SQL безопасна.
function dictionaryRouter(table: string, fields: Field[]) {
  const router = Router();
  router.use(requireAuth, requirePasswordChanged);

  const select = ["id", ...fields.map((f) => f.column), "is_active"].join(", ");

  const toDto = (row: any) => {
    const dto: Record<string, unknown> = { id: row.id, isActive: row.is_active };
    for (const f of fields) dto[f.key] = row[f.column];
    return dto;
  };

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const where = req.query.active === "1" ? "WHERE is_active" : "";
      const result = await pool.query(`SELECT ${select} FROM ${table} ${where} ORDER BY name`);
      res.json({ items: result.rows.map(toDto) });
    })
  );

  router.post(
    "/",
    requireRole("admin"),
    asyncHandler(async (req, res) => {
      const values: string[] = [];
      for (const f of fields) {
        const parsed = cleanString(req.body?.[f.key], f.label, f.max, f.required);
        if ("error" in parsed) {
          res.status(400).json({ message: parsed.error });
          return;
        }
        values.push(parsed.value);
      }

      try {
        const placeholders = values.map((_, i) => `$${i + 1}`).join(", ");
        const result = await pool.query(
          `INSERT INTO ${table} (${fields.map((f) => f.column).join(", ")})
           VALUES (${placeholders}) RETURNING ${select}`,
          values
        );
        res.status(201).json({ item: toDto(result.rows[0]) });
      } catch (error) {
        if (isDuplicate(error)) {
          res.status(409).json({ message: "Запись с таким названием уже существует" });
          return;
        }
        throw error;
      }
    })
  );

  router.patch(
    "/:id",
    requireRole("admin"),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ message: "Некорректный идентификатор" });
        return;
      }

      const sets: string[] = [];
      const values: unknown[] = [];

      for (const f of fields) {
        if (req.body?.[f.key] === undefined) continue;
        const parsed = cleanString(req.body[f.key], f.label, f.max, f.required);
        if ("error" in parsed) {
          res.status(400).json({ message: parsed.error });
          return;
        }
        values.push(parsed.value);
        sets.push(`${f.column} = $${values.length}`);
      }

      if (req.body?.isActive !== undefined) {
        if (typeof req.body.isActive !== "boolean") {
          res.status(400).json({ message: "Некорректный статус" });
          return;
        }
        values.push(req.body.isActive);
        sets.push(`is_active = $${values.length}`);
      }

      if (sets.length === 0) {
        res.status(400).json({ message: "Нет данных для изменения" });
        return;
      }

      values.push(id);
      try {
        const result = await pool.query(
          `UPDATE ${table} SET ${sets.join(", ")}, updated_at = now()
           WHERE id = $${values.length} RETURNING ${select}`,
          values
        );
        if (result.rows.length === 0) {
          res.status(404).json({ message: "Запись не найдена" });
          return;
        }
        res.json({ item: toDto(result.rows[0]) });
      } catch (error) {
        if (isDuplicate(error)) {
          res.status(409).json({ message: "Запись с таким названием уже существует" });
          return;
        }
        throw error;
      }
    })
  );

  return router;
}

export const categoriesRouter = dictionaryRouter("service_categories", [
  { key: "name", column: "name", label: "Название", required: true, max: 150 },
]);

export const legalFormsRouter = dictionaryRouter("legal_forms", [
  { key: "name", column: "name", label: "Сокращение", required: true, max: 50 },
  { key: "fullName", column: "full_name", label: "Полное название", required: false, max: 200 },
]);

export const paymentMethodsRouter = dictionaryRouter("payment_methods", [
  { key: "name", column: "name", label: "Название", required: true, max: 150 },
  { key: "details", column: "details", label: "Реквизиты", required: false, max: 1000 },
  { key: "comment", column: "comment", label: "Комментарий", required: false, max: 1000 },
]);