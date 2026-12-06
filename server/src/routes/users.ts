import { Router } from "express";
import bcrypt from "bcryptjs";
import { withTransaction } from "../db.js";
import { pool } from "../db.js";
import { requireAuth, requirePasswordChanged, requireRole, ROLES } from "../auth.js";
import { asyncHandler } from "../http.js";
import { diffFields, writeAudit } from "../audit.js";

export const usersRouter = Router();
usersRouter.use(requireAuth, requirePasswordChanged);
usersRouter.use((req, res, next) => {
  if (req.method === "GET") return requireRole("admin", "director")(req, res, next);
  return requireRole("admin")(req, res, next);
});

const LOGIN_PATTERN = /^[a-z0-9._-]{3,50}$/;
const SELECT_FIELDS =
  "id, login, full_name, role, is_active, must_change_password, created_at";

function toDto(row: any) {
  return {
    id: row.id,
    login: row.login,
    fullName: row.full_name,
    role: row.role,
    isActive: row.is_active,
    mustChangePassword: row.must_change_password,
    createdAt: row.created_at,
  };
}

// Что попадает в журнал. Пароли и хэши сюда не входят.
function auditSnapshot(row: any): Record<string, unknown> {
  return {
    login: row.login,
    fullName: row.full_name,
    role: row.role,
    isActive: row.is_active,
  };
}

usersRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const result = await pool.query(`SELECT ${SELECT_FIELDS} FROM users ORDER BY id`);
    res.json({ users: result.rows.map(toDto) });
  })
);

usersRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { login, fullName, role, password } = req.body ?? {};
    const cleanLogin = typeof login === "string" ? login.trim().toLowerCase() : "";

    if (!LOGIN_PATTERN.test(cleanLogin)) {
      res.status(400).json({
        message: "Логин: от 3 до 50 символов, латиница, цифры, точка, дефис, подчёркивание",
      });
      return;
    }
    if (typeof fullName !== "string" || !fullName.trim()) {
      res.status(400).json({ message: "Укажите ФИО" });
      return;
    }
    if (!ROLES.includes(role)) {
      res.status(400).json({ message: "Выберите роль" });
      return;
    }
    if (typeof password !== "string" || password.length < 8) {
      res.status(400).json({ message: "Временный пароль должен быть не короче 8 символов" });
      return;
    }

    const hash = await bcrypt.hash(password, 12);

    try {
      const created = await withTransaction(async (db) => {
        const result = await db.query(
          `INSERT INTO users (login, full_name, password_hash, role, must_change_password)
           VALUES ($1, $2, $3, $4, TRUE)
           RETURNING ${SELECT_FIELDS}`,
          [cleanLogin, fullName.trim(), hash, role]
        );
        const row = result.rows[0];
        await writeAudit(db, {
          user: req.user!,
          action: "create",
          entityType: "user",
          entityId: row.id,
          entityLabel: row.login,
          changes: diffFields({}, auditSnapshot(row), ["login", "fullName", "role"]),
        });
        return row;
      });
      res.status(201).json({ user: toDto(created) });
    } catch (error: any) {
      if (error.code === "23505") {
        res.status(409).json({ message: "Пользователь с таким логином уже существует" });
        return;
      }
      throw error;
    }
  })
);

usersRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const { fullName, role, isActive } = req.body ?? {};

    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    if (fullName !== undefined && (typeof fullName !== "string" || !fullName.trim())) {
      res.status(400).json({ message: "Укажите ФИО" });
      return;
    }
    if (role !== undefined && !ROLES.includes(role)) {
      res.status(400).json({ message: "Некорректная роль" });
      return;
    }
    if (isActive !== undefined && typeof isActive !== "boolean") {
      res.status(400).json({ message: "Некорректный статус" });
      return;
    }
    if (
      id === req.user!.id &&
      ((role !== undefined && role !== req.user!.role) || isActive === false)
    ) {
      res.status(400).json({ message: "Нельзя менять собственную роль или блокировать себя" });
      return;
    }

    const updated = await withTransaction(async (db) => {
      const beforeResult = await db.query(
        `SELECT ${SELECT_FIELDS} FROM users WHERE id = $1 FOR UPDATE`,
        [id]
      );
      const before = beforeResult.rows[0];
      if (!before) return null;

      const afterResult = await db.query(
        `UPDATE users
         SET full_name = COALESCE($1, full_name),
             role = COALESCE($2, role),
             is_active = COALESCE($3, is_active),
             updated_at = now()
         WHERE id = $4
         RETURNING ${SELECT_FIELDS}`,
        [fullName?.trim() ?? null, role ?? null, isActive ?? null, id]
      );
      const after = afterResult.rows[0];

      const changes = diffFields(auditSnapshot(before), auditSnapshot(after), [
        "fullName",
        "role",
        "isActive",
      ]);
      const keys = Object.keys(changes);
      if (keys.length > 0) {
        let action = "update";
        if (keys.length === 1 && keys[0] === "isActive") {
          action = after.is_active ? "unblock" : "block";
        } else if (keys.length === 1 && keys[0] === "role") {
          action = "change_role";
        }
        await writeAudit(db, {
          user: req.user!,
          action,
          entityType: "user",
          entityId: id,
          entityLabel: after.login,
          changes,
        });
      }
      return after;
    });

    if (!updated) {
      res.status(404).json({ message: "Пользователь не найден" });
      return;
    }
    res.json({ user: toDto(updated) });
  })
);

usersRouter.post(
  "/:id/reset-password",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const { password } = req.body ?? {};

    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    if (typeof password !== "string" || password.length < 8) {
      res.status(400).json({ message: "Временный пароль должен быть не короче 8 символов" });
      return;
    }

    const hash = await bcrypt.hash(password, 12);
    const target = await withTransaction(async (db) => {
      const result = await db.query(
        `UPDATE users
         SET password_hash = $1, must_change_password = TRUE,
             token_version = token_version + 1, updated_at = now()
         WHERE id = $2
         RETURNING id, login`,
        [hash, id]
      );
      const row = result.rows[0];
      if (row) {
        await writeAudit(db, {
          user: req.user!,
          action: "reset_password",
          entityType: "user",
          entityId: row.id,
          entityLabel: row.login,
        });
      }
      return row;
    });

    if (!target) {
      res.status(404).json({ message: "Пользователь не найден" });
      return;
    }
    res.json({ message: "Пароль сброшен. Пользователь сменит его при следующем входе" });
  })
);

usersRouter.post(
  "/:id/logout",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }

    const target = await withTransaction(async (db) => {
      const result = await db.query(
        `UPDATE users SET token_version = token_version + 1, updated_at = now()
         WHERE id = $1 RETURNING id, login`,
        [id]
      );
      const row = result.rows[0];
      if (row) {
        await writeAudit(db, {
          user: req.user!,
          action: "end_sessions",
          entityType: "user",
          entityId: row.id,
          entityLabel: row.login,
        });
      }
      return row;
    });

    if (!target) {
      res.status(404).json({ message: "Пользователь не найден" });
      return;
    }
    res.json({ message: "Все сеансы пользователя завершены" });
  })
);