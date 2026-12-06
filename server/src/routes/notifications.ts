import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requirePasswordChanged } from "../auth.js";
import { asyncHandler } from "../http.js";

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth, requirePasswordChanged);

function toDto(row: any) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    isRead: row.is_read,
    createdAt: row.created_at,
  };
}

notificationsRouter.get(
  "/unread-count",
  asyncHandler(async (req, res) => {
    const result = await pool.query(
      "SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND NOT is_read",
      [req.user!.id]
    );
    res.json({ count: result.rows[0].count });
  })
);

notificationsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const onlyUnread = req.query.unread === "1";
    const where = `WHERE user_id = $1 ${onlyUnread ? "AND NOT is_read" : ""}`;

    const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const rows = await pool.query(
      `SELECT id, type, title, body, link, is_read, created_at
       FROM notifications ${where}
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );
    const total = await pool.query(
      `SELECT count(*)::int AS total FROM notifications ${where}`,
      [userId]
    );
    const unread = await pool.query(
      "SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND NOT is_read",
      [userId]
    );

    res.json({
      notifications: rows.rows.map(toDto),
      total: total.rows[0].total,
      unread: unread.rows[0].count,
    });
  })
);

notificationsRouter.post(
  "/read-all",
  asyncHandler(async (req, res) => {
    await pool.query(
      "UPDATE notifications SET is_read = TRUE, read_at = now() WHERE user_id = $1 AND NOT is_read",
      [req.user!.id]
    );
    res.json({ ok: true });
  })
);

// Отметить можно только своё уведомление.
notificationsRouter.post(
  "/:id/read",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const result = await pool.query(
      `UPDATE notifications SET is_read = TRUE, read_at = COALESCE(read_at, now())
       WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, req.user!.id]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ message: "Уведомление не найдено" });
      return;
    }
    res.json({ ok: true });
  })
);