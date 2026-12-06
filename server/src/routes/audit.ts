import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requirePasswordChanged, requireRole } from "../auth.js";
import { asyncHandler } from "../http.js";

export const auditRouter = Router();
auditRouter.use(requireAuth, requirePasswordChanged, requireRole("admin", "director"));

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

auditRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    const entityType = text(req.query.entityType);
    if (entityType) where.push(`entity_type = ${add(entityType)}`);

    const entityId = Number(req.query.entityId);
    if (req.query.entityId && Number.isInteger(entityId)) {
      where.push(`entity_id = ${add(entityId)}`);
    }

    const userId = Number(req.query.userId);
    if (req.query.userId && Number.isInteger(userId)) {
      where.push(`user_id = ${add(userId)}`);
    }

    const action = text(req.query.action);
    if (action) where.push(`action = ${add(action)}`);

    // Границы дат считаются по времени Душанбе.
    const dateFrom = text(req.query.dateFrom);
    if (dateFrom) {
      if (!DATE_PATTERN.test(dateFrom)) {
        res.status(400).json({ message: "Некорректная дата начала" });
        return;
      }
      where.push(`created_at >= ${add(dateFrom)}::date::timestamp AT TIME ZONE 'Asia/Dushanbe'`);
    }

    const dateTo = text(req.query.dateTo);
    if (dateTo) {
      if (!DATE_PATTERN.test(dateTo)) {
        res.status(400).json({ message: "Некорректная дата окончания" });
        return;
      }
      where.push(
        `created_at < (${add(dateTo)}::date + 1)::timestamp AT TIME ZONE 'Asia/Dushanbe'`
      );
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const count = await pool.query(`SELECT count(*)::int AS total FROM audit_log ${whereSql}`, params);

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const rows = await pool.query(
      `SELECT id, created_at, user_id, user_name, action, entity_type, entity_id, entity_label, changes
       FROM audit_log ${whereSql}
       ORDER BY created_at DESC, id DESC
       LIMIT ${add(limit)} OFFSET ${add(offset)}`,
      params
    );

    res.json({
      entries: rows.rows.map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        userId: r.user_id,
        userName: r.user_name,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        entityLabel: r.entity_label,
        changes: r.changes,
      })),
      total: count.rows[0].total,
    });
  })
);