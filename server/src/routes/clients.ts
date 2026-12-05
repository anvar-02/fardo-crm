import { Router } from "express";
import type { PoolClient } from "pg";
import { pool } from "../db.js";
import { requireAuth, requirePasswordChanged, requireRole, type AuthUser } from "../auth.js";
import { asyncHandler } from "../http.js";

export const clientsRouter = Router();
clientsRouter.use(requireAuth, requirePasswordChanged);

const TYPES = ["individual", "legal"];
const STATUSES = ["potential", "active", "inactive", "archived"];
const VIEW_ALL_ROLES = ["admin", "accountant", "director"];

const SELECT = `
  SELECT c.id, c.type, c.name, c.legal_form_id, lf.name AS legal_form_name,
         c.head_name, c.inn,
         to_char(c.passport_issued_at, 'YYYY-MM-DD') AS passport_issued_at,
         to_char(c.passport_expires_at, 'YYYY-MM-DD') AS passport_expires_at,
         c.address, c.phone, c.email, c.status, c.created_by,
         c.created_at, c.updated_at,
         COALESCE((
           SELECT json_agg(json_build_object('id', u.id, 'fullName', u.full_name) ORDER BY u.full_name)
           FROM client_managers cm
           JOIN users u ON u.id = cm.user_id
           WHERE cm.client_id = c.id
         ), '[]'::json) AS managers
  FROM clients c
  LEFT JOIN legal_forms lf ON lf.id = c.legal_form_id`;

// ---------- права доступа ----------

function isOwn(user: AuthUser, row: any): boolean {
  const managers: { id: number }[] = row.managers ?? [];
  return row.created_by === user.id || managers.some((m) => m.id === user.id);
}

function canView(user: AuthUser, row: any): boolean {
  return VIEW_ALL_ROLES.includes(user.role) || isOwn(user, row);
}

function canEdit(user: AuthUser, row: any): boolean {
  return user.role === "admin" || (user.role === "manager" && isOwn(user, row));
}

function toDto(row: any, user: AuthUser) {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    legalFormId: row.legal_form_id,
    legalFormName: row.legal_form_name,
    headName: row.head_name,
    inn: row.inn,
    passportIssuedAt: row.passport_issued_at,
    passportExpiresAt: row.passport_expires_at,
    address: row.address,
    phone: row.phone,
    email: row.email,
    status: row.status,
    managers: row.managers,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    canEdit: canEdit(user, row),
  };
}

// ---------- проверка введённых данных ----------

interface TextField {
  key: string;
  column: string;
  label: string;
  max: number;
  required?: boolean;
  types: string[];
  validate?: (value: string) => string | null;
}

const BOTH = ["individual", "legal"];

const TEXT_FIELDS: TextField[] = [
  { key: "name", column: "name", label: "Название или ФИО", max: 250, required: true, types: BOTH },
  { key: "headName", column: "head_name", label: "Руководитель", max: 250, types: ["legal"] },
  {
    key: "inn",
    column: "inn",
    label: "ИНН",
    max: 20,
    types: BOTH,
    validate: (v) => (/^\d{9,12}$/.test(v) ? null : "ИНН: только цифры, от 9 до 12 знаков"),
  },
  { key: "address", column: "address", label: "Адрес", max: 1000, types: BOTH },
  {
    key: "phone",
    column: "phone",
    label: "Телефон",
    max: 40,
    types: BOTH,
    validate: (v) => (v.replace(/\D/g, "").length >= 5 ? null : "Телефон: не меньше 5 цифр"),
  },
  {
    key: "email",
    column: "email",
    label: "Email",
    max: 200,
    types: BOTH,
    validate: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : "Email указан неверно"),
  },
];

function parseDate(raw: unknown, label: string): { value: string | null } | { error: string } {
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

type Parsed = { data: Record<string, unknown> } | { error: string };

function parseClient(body: any, type: string, partial: boolean): Parsed {
  const data: Record<string, unknown> = {};
  const has = (key: string) => body?.[key] !== undefined;

  for (const f of TEXT_FIELDS) {
    if (!f.types.includes(type)) continue;
    if (partial && !has(f.key)) continue;

    const value = typeof body?.[f.key] === "string" ? body[f.key].trim() : "";
    if (f.required && !value) return { error: `Заполните поле: ${f.label}` };
    if (value.length > f.max) return { error: `${f.label}: не длиннее ${f.max} символов` };
    if (value && f.validate) {
      const message = f.validate(value);
      if (message) return { error: message };
    }
    data[f.column] = value;
  }

  if (!partial || has("status")) {
    const status = body?.status ?? "potential";
    if (!STATUSES.includes(status)) return { error: "Некорректный статус клиента" };
    data.status = status;
  }

  if (type === "legal" && (!partial || has("legalFormId"))) {
    const legalFormId = Number(body?.legalFormId);
    if (!Number.isInteger(legalFormId) || legalFormId <= 0) return { error: "Выберите ОПФ" };
    data.legal_form_id = legalFormId;
  }

  if (type === "individual") {
    const dateFields = [
      ["passportIssuedAt", "passport_issued_at", "Паспорт, дата выдачи"],
      ["passportExpiresAt", "passport_expires_at", "Паспорт, действителен до"],
    ] as const;
    for (const [key, column, label] of dateFields) {
      if (partial && !has(key)) continue;
      const parsed = parseDate(body?.[key], label);
      if ("error" in parsed) return parsed;
      data[column] = parsed.value;
    }
    const issued = data.passport_issued_at;
    const expires = data.passport_expires_at;
    if (typeof issued === "string" && typeof expires === "string" && expires < issued) {
      return { error: "Паспорт: срок действия раньше даты выдачи" };
    }
  }

  return { data };
}

// ---------- вспомогательное ----------

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null
    ? (error as { code?: string }).code
    : undefined;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

async function loadClient(id: number) {
  const result = await pool.query(`${SELECT} WHERE c.id = $1`, [id]);
  return result.rows[0];
}

async function validManagerIds(raw: unknown): Promise<number[] | null> {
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

async function setManagers(db: PoolClient, clientId: number, ids: number[]) {
  await db.query("DELETE FROM client_managers WHERE client_id = $1", [clientId]);
  if (ids.length > 0) {
    await db.query(
      "INSERT INTO client_managers (client_id, user_id) SELECT $1, unnest($2::int[])",
      [clientId, ids]
    );
  }
}

// ---------- маршруты ----------

// Список менеджеров для выбора ответственных и для фильтра.
clientsRouter.get(
  "/managers",
  asyncHandler(async (_req, res) => {
    const result = await pool.query(
      "SELECT id, full_name FROM users WHERE role = 'manager' AND is_active ORDER BY full_name"
    );
    res.json({ managers: result.rows.map((r) => ({ id: r.id, fullName: r.full_name })) });
  })
);

// Предупреждение о возможном дубликате по ИНН.
clientsRouter.get(
  "/check-inn",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const inn = typeof req.query.inn === "string" ? req.query.inn.trim() : "";
    if (!inn) {
      res.json({ matches: [] });
      return;
    }
    const excludeId = Number(req.query.excludeId) || 0;
    const result = await pool.query(
      `${SELECT} WHERE c.inn = $1 AND c.id <> $2 ORDER BY c.name LIMIT 5`,
      [inn, excludeId]
    );
    res.json({
      matches: result.rows.map((row) => ({
        id: row.id,
        name: row.name,
        type: row.type,
        status: row.status,
        managers: row.managers,
        canOpen: canView(user, row),
      })),
    });
  })
);

// Реестр с поиском и фильтрами.
clientsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (user.role === "manager") {
      const p = add(user.id);
      where.push(
        `(c.created_by = ${p} OR EXISTS (
           SELECT 1 FROM client_managers cm WHERE cm.client_id = c.id AND cm.user_id = ${p}))`
      );
    }

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q) {
      const like = `%${escapeLike(q)}%`;
      const parts = [`c.name ILIKE ${add(like)}`, `c.inn LIKE ${add(like)}`];
      const digits = q.replace(/\D/g, "");
      if (digits.length >= 3) {
        parts.push(`regexp_replace(c.phone, '\\D', '', 'g') LIKE ${add(`%${digits}%`)}`);
      }
      where.push(`(${parts.join(" OR ")})`);
    }

    const type = req.query.type;
    if (typeof type === "string" && type) {
      if (!TYPES.includes(type)) {
        res.status(400).json({ message: "Некорректный тип клиента" });
        return;
      }
      where.push(`c.type = ${add(type)}`);
    }

    const legalFormId = Number(req.query.legalFormId);
    if (req.query.legalFormId && Number.isInteger(legalFormId)) {
      where.push(`c.legal_form_id = ${add(legalFormId)}`);
    }

    const managerId = Number(req.query.managerId);
    if (req.query.managerId && Number.isInteger(managerId)) {
      where.push(
        `EXISTS (SELECT 1 FROM client_managers cm2
                 WHERE cm2.client_id = c.id AND cm2.user_id = ${add(managerId)})`
      );
    }

    const status = req.query.status;
    if (typeof status === "string" && status) {
      if (!STATUSES.includes(status)) {
        res.status(400).json({ message: "Некорректный статус" });
        return;
      }
      where.push(`c.status = ${add(status)}`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const count = await pool.query(`SELECT count(*)::int AS total FROM clients c ${whereSql}`, params);

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const rows = await pool.query(
      `${SELECT} ${whereSql} ORDER BY c.name, c.id LIMIT ${add(limit)} OFFSET ${add(offset)}`,
      params
    );

    res.json({ clients: rows.rows.map((row) => toDto(row, user)), total: count.rows[0].total });
  })
);

clientsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const row = await loadClient(id);
    if (!row || !canView(user, row)) {
      res.status(404).json({ message: "Клиент не найден" });
      return;
    }
    res.json({ client: toDto(row, user) });
  })
);

clientsRouter.post(
  "/",
  requireRole("admin", "manager"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const type = req.body?.type;
    if (!TYPES.includes(type)) {
      res.status(400).json({ message: "Выберите тип клиента" });
      return;
    }

    const parsed = parseClient(req.body, type, false);
    if ("error" in parsed) {
      res.status(400).json({ message: parsed.error });
      return;
    }

    let managerIds: number[];
    if (user.role === "manager") {
      managerIds = [user.id]; // создатель сразу становится ответственным
    } else {
      const ids = await validManagerIds(req.body?.managerIds ?? []);
      if (ids === null) {
        res.status(400).json({ message: "Некорректный список менеджеров" });
        return;
      }
      managerIds = ids;
    }

    const data = { ...parsed.data, type, created_by: user.id };
    const columns = Object.keys(data);
    const values = Object.values(data);

    let id: number;
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const inserted = await db.query(
        `INSERT INTO clients (${columns.join(", ")})
         VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
        values
      );
      id = inserted.rows[0].id;
      await setManagers(db, id, managerIds);
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      if (errorCode(error) === "23503") {
        res.status(400).json({ message: "Выбранная ОПФ не найдена" });
        return;
      }
      throw error;
    } finally {
      db.release();
    }

    res.status(201).json({ client: toDto(await loadClient(id), user) });
  })
);

clientsRouter.patch(
  "/:id",
  requireRole("admin", "manager"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }

    const existing = await loadClient(id);
    if (!existing || !canView(user, existing)) {
      res.status(404).json({ message: "Клиент не найден" });
      return;
    }
    if (!canEdit(user, existing)) {
      res.status(403).json({ message: "Недостаточно прав" });
      return;
    }
    if (user.role !== "admin" && req.body?.managerIds !== undefined) {
      res.status(403).json({ message: "Назначать ответственных менеджеров может администратор" });
      return;
    }
    if (req.body?.type !== undefined && req.body.type !== existing.type) {
      res.status(400).json({ message: "Тип клиента изменить нельзя" });
      return;
    }

    const parsed = parseClient(req.body, existing.type, true);
    if ("error" in parsed) {
      res.status(400).json({ message: parsed.error });
      return;
    }

    let managerIds: number[] | null = null;
    if (req.body?.managerIds !== undefined) {
      const ids = await validManagerIds(req.body.managerIds);
      if (ids === null) {
        res.status(400).json({ message: "Некорректный список менеджеров" });
        return;
      }
      managerIds = ids;
    }

    const columns = Object.keys(parsed.data);
    if (columns.length === 0 && managerIds === null) {
      res.status(400).json({ message: "Нет данных для изменения" });
      return;
    }

    const values = Object.values(parsed.data);
    const sets = columns.map((column, i) => `${column} = $${i + 1}`);
    sets.push("updated_at = now()");
    values.push(id);

    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query(`UPDATE clients SET ${sets.join(", ")} WHERE id = $${values.length}`, values);
      if (managerIds !== null) await setManagers(db, id, managerIds);
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      if (errorCode(error) === "23503") {
        res.status(400).json({ message: "Выбранная ОПФ не найдена" });
        return;
      }
      throw error;
    } finally {
      db.release();
    }

    res.json({ client: toDto(await loadClient(id), user) });
  })
);