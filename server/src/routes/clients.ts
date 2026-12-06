import { Router } from "express";
import type { PoolClient } from "pg";
import { pool, withTransaction } from "../db.js";
import { diffFields, writeAudit, type Db } from "../audit.js";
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
    validate: (v) => {
      const parts = v.split("@");
      const ok =
        parts.length === 2 &&
        parts[0].length > 0 &&
        parts[1].includes(".") &&
        !parts[1].startsWith(".") &&
        !parts[1].endsWith(".") &&
        !v.includes(" ");
      return ok ? null : "Email указан неверно";
    },
  },
];