import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requirePasswordChanged, requireRole } from "../auth.js";
import { asyncHandler } from "../http.js";

export const servicesRouter = Router();
servicesRouter.use(requireAuth, requirePasswordChanged);

const BILLING_TYPES = ["one_time", "monthly"];
const PRICE_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;

const SELECT = `
  SELECT s.id, s.name, s.category_id, c.name AS category_name,
         s.billing_type, s.base_price, s.description, s.is_active
  FROM services s
  JOIN service_categories c ON c.id = s.category_id`;

function toDto(row: any) {
  return {
    id: row.id,
    name: row.name,
    categoryId: row.category_id,
    categoryName: row.category_name,
    billingType: row.billing_type,
    basePrice: row.base_price, // строка вида "1500.00", без потери точности
    description: row.description,
    isActive: row.is_active,
  };
}

type Parsed = { data: Record<string, unknown> } | { error: string };

function parseService(body: any, partial: boolean): Parsed {
  const data: Record<string, unknown> = {};
  const has = (key: string) => body?.[key] !== undefined;

  if (!partial || has("name")) {
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name) return { error: "Укажите название услуги" };
    if (name.length > 200) return { error: "Название не длиннее 200 символов" };
    data.name = name;
  }

  if (!partial || has("categoryId")) {
    const categoryId = Number(body?.categoryId);
    if (!Number.isInteger(categoryId)) return { error: "Выберите категорию" };
    data.category_id = categoryId;
  }

  if (!partial || has("billingType")) {
    if (!BILLING_TYPES.includes(body?.billingType)) {
      return { error: "Выберите тип оплаты: разовая или ежемесячная" };
    }
    data.billing_type = body.billingType;
  }

  if (!partial || has("basePrice")) {
    const price = String(body?.basePrice ?? "").trim().replace(",", ".");
    if (!PRICE_PATTERN.test(price)) {
      return { error: "Стоимость: число не меньше 0, не больше двух знаков после запятой" };
    }
    data.base_price = price;
  }

  if (has("description")) {
    if (typeof body.description !== "string" || body.description.length > 2000) {
      return { error: "Описание не длиннее 2000 символов" };
    }
    data.description = body.description.trim();
  }

  if (has("isActive")) {
    if (typeof body.isActive !== "boolean") return { error: "Некорректный статус" };
    data.is_active = body.isActive;
  }

  return { data };
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null
    ? (error as { code?: string }).code
    : undefined;
}

servicesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const where = req.query.active === "1" ? "WHERE s.is_active" : "";
    const result = await pool.query(`${SELECT} ${where} ORDER BY c.name, s.name`);
    res.json({ items: result.rows.map(toDto) });
  })
);

servicesRouter.post(
  "/",
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const parsed = parseService(req.body, false);
    if ("error" in parsed) {
      res.status(400).json({ message: parsed.error });
      return;
    }

    const columns = Object.keys(parsed.data);
    const values = Object.values(parsed.data);

    try {
      const inserted = await pool.query(
        `INSERT INTO services (${columns.join(", ")})
         VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
        values
      );
      const result = await pool.query(`${SELECT} WHERE s.id = $1`, [inserted.rows[0].id]);
      res.status(201).json({ item: toDto(result.rows[0]) });
    } catch (error) {
      if (errorCode(error) === "23505") {
        res.status(409).json({ message: "Услуга с таким названием уже существует" });
        return;
      }
      if (errorCode(error) === "23503") {
        res.status(400).json({ message: "Выбранная категория не найдена" });
        return;
      }
      throw error;
    }
  })
);

servicesRouter.patch(
  "/:id",
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }

    const parsed = parseService(req.body, true);
    if ("error" in parsed) {
      res.status(400).json({ message: parsed.error });
      return;
    }

    const columns = Object.keys(parsed.data);
    if (columns.length === 0) {
      res.status(400).json({ message: "Нет данных для изменения" });
      return;
    }

    const values = Object.values(parsed.data);
    const sets = columns.map((column, i) => `${column} = $${i + 1}`);
    values.push(id);

    try {
      const updated = await pool.query(
        `UPDATE services SET ${sets.join(", ")}, updated_at = now()
         WHERE id = $${values.length} RETURNING id`,
        values
      );
      if (updated.rows.length === 0) {
        res.status(404).json({ message: "Услуга не найдена" });
        return;
      }
      const result = await pool.query(`${SELECT} WHERE s.id = $1`, [id]);
      res.json({ item: toDto(result.rows[0]) });
    } catch (error) {
      if (errorCode(error) === "23505") {
        res.status(409).json({ message: "Услуга с таким названием уже существует" });
        return;
      }
      if (errorCode(error) === "23503") {
        res.status(400).json({ message: "Выбранная категория не найдена" });
        return;
      }
      throw error;
    }
  })
);