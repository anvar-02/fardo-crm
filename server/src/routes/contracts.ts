import { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { diffFields, writeAudit, type Db } from "../audit.js";
import { requireAuth, requirePasswordChanged, requireRole, type AuthUser } from "../auth.js";
import { asyncHandler } from "../http.js";
import { nextNumber } from "../numbering.js";
import { parseDate } from "../validation.js";
import { notifyDealTeam, notifyRoles } from "../notifications.js";
import { generateChargesForContract } from "../finance.js";

export const contractsRouter = Router();
contractsRouter.use(requireAuth, requirePasswordChanged);

const STATUSES = ["draft", "pending", "active", "completed", "cancelled", "archived"];
const ACTIONS = ["submit", "approve", "return", "cancel", "complete", "archive"];
const VIEW_ALL_ROLES = ["admin", "accountant", "director"];

const SELECT = `
  SELECT c.id, c.number, c.deal_id, c.client_id, cl.name AS client_name, cl.type AS client_type,
         c.service_id, c.service_name, c.billing_type, c.price,
         to_char(c.start_date, 'YYYY-MM-DD') AS start_date,
         to_char(c.end_date, 'YYYY-MM-DD') AS end_date,
         c.billing_day, c.payment_term_days, c.comment, c.status,
         c.approved_at, au.full_name AS approved_by_name,
         c.created_by, d.created_by AS deal_created_by, c.created_at, c.updated_at,
         (c.end_date - (now() AT TIME ZONE 'Asia/Dushanbe')::date) AS days_left,
         COALESCE((SELECT value::int FROM settings WHERE key = 'contract_expiry_days'), 30) AS expiry_days,
         COALESCE((
           SELECT json_agg(json_build_object('id', u.id, 'fullName', u.full_name) ORDER BY u.full_name)
           FROM deal_managers dm
           JOIN users u ON u.id = dm.user_id
           WHERE dm.deal_id = c.deal_id
         ), '[]'::json) AS managers
  FROM contracts c
  JOIN clients cl ON cl.id = c.client_id
  JOIN deals d ON d.id = c.deal_id
  LEFT JOIN users au ON au.id = c.approved_by`;

// ---------- права доступа ----------

function isOwn(user: AuthUser, row: any): boolean {
  const managers: { id: number }[] = row.managers ?? [];
  return (
    row.created_by === user.id ||
    row.deal_created_by === user.id ||
    managers.some((m) => m.id === user.id)
  );
}

export function canView(user: AuthUser, row: any): boolean {
  return VIEW_ALL_ROLES.includes(user.role) || isOwn(user, row);
}

export function canManage(user: AuthUser, row: any): boolean {
  return user.role === "admin" || (user.role === "manager" && isOwn(user, row));
}

function allowedActions(user: AuthUser, row: any): string[] {
  const supervisor = user.role === "admin" || user.role === "director";
  switch (row.status) {
    case "draft":
      return canManage(user, row) ? ["submit", "cancel"] : [];
    case "pending": {
      const actions: string[] = [];
      if (user.role === "director") actions.push("approve", "return");
      if (supervisor) actions.push("cancel");
      return actions;
    }
    case "active":
      return supervisor ? ["complete", "cancel"] : [];
    case "completed":
    case "cancelled":
      return supervisor ? ["archive"] : [];
    default:
      return [];
  }
}

function toDto(row: any, user: AuthUser) {
  return {
    id: row.id,
    number: row.number,
    dealId: row.deal_id,
    clientId: row.client_id,
    clientName: row.client_name,
    clientType: row.client_type,
    serviceId: row.service_id,
    serviceName: row.service_name,
    billingType: row.billing_type,
    price: row.price,
    startDate: row.start_date,
    endDate: row.end_date,
    billingDay: row.billing_day,
    paymentTermDays: row.payment_term_days,
    comment: row.comment,
    status: row.status,
    approvedAt: row.approved_at,
    approvedByName: row.approved_by_name,
    daysLeft: row.days_left,
    expiryDays: row.expiry_days,
    managers: row.managers,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    canEdit: row.status === "draft" && canManage(user, row),
    allowedActions: allowedActions(user, row),
  };
}

// ---------- журнал ----------

const AUDIT_KEYS = [
  "number",
  "clientName",
  "serviceName",
  "price",
  "startDate",
  "endDate",
  "billingDay",
  "paymentTermDays",
  "comment",
  "status",
];

function auditSnapshot(row: any): Record<string, unknown> {
  return {
    number: row.number,
    clientName: row.client_name,
    serviceName: row.service_name,
    price: row.price,
    startDate: row.start_date,
    endDate: row.end_date,
    billingDay: row.billing_day,
    paymentTermDays: row.payment_term_days,
    comment: row.comment,
    status: row.status,
  };
}

function contractLabel(row: any): string {
  return `Договор ${row.number}: ${row.client_name}`;
}

function userName(user: AuthUser): string {
  return `${user.fullName} (${user.login})`;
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

export async function loadContract(id: number, db: Db = pool, lock = false) {
  const result = await db.query(`${SELECT} WHERE c.id = $1 ${lock ? "FOR UPDATE OF c" : ""}`, [id]);
  return result.rows[0];
}

async function addEvent(
  db: Db,
  contractId: number,
  user: AuthUser,
  action: string,
  from: string | null,
  to: string,
  comment = ""
) {
  await db.query(
    `INSERT INTO contract_events (contract_id, user_id, user_name, action, from_status, to_status, comment)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [contractId, user.id, userName(user), action, from, to, comment]
  );
}

// Проверяет параметры договора. Значения, которых нет в запросе, берутся из текущей записи.
function parseParams(body: any, row: any): { data: Record<string, unknown> } | { error: string } {
  const has = (key: string) => body?.[key] !== undefined;
  const monthly = row.billing_type === "monthly";

  const start = has("startDate")
    ? parseDate(body.startDate, "Дата начала")
    : { value: row.start_date as string | null };
  if ("error" in start) return start;
  if (!start.value) return { error: "Укажите дату начала" };

  const end = has("endDate")
    ? parseDate(body.endDate, "Дата окончания")
    : { value: row.end_date as string | null };
  if ("error" in end) return end;
  if (monthly && !end.value) return { error: "Для ежемесячного договора укажите дату окончания" };
  if (end.value && end.value < start.value) return { error: "Дата окончания раньше даты начала" };

  let billingDay: number | null = null;
  if (monthly) {
    const raw = has("billingDay") ? Number(body.billingDay) : Number(row.billing_day);
    if (!Number.isInteger(raw) || raw < 1 || raw > 28) {
      return { error: "День начисления: число от 1 до 28" };
    }
    billingDay = raw;
  }

  const term = has("paymentTermDays") ? Number(body.paymentTermDays) : Number(row.payment_term_days);
  if (!Number.isInteger(term) || term < 0 || term > 365) {
    return { error: "Срок оплаты: от 0 до 365 дней" };
  }

  const comment = has("comment") ? String(body.comment ?? "").trim() : String(row.comment ?? "");
  if (comment.length > 2000) return { error: "Комментарий не длиннее 2000 символов" };

  return {
    data: {
      start_date: start.value,
      end_date: end.value,
      billing_day: billingDay,
      payment_term_days: term,
      comment,
    },
  };
}

// ---------- маршруты ----------

contractsRouter.get(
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
        `(c.created_by = ${p} OR d.created_by = ${p} OR EXISTS (
           SELECT 1 FROM deal_managers dm WHERE dm.deal_id = c.deal_id AND dm.user_id = ${p}))`
      );
    }

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q) {
      const like = `%${escapeLike(q)}%`;
      where.push(
        `(c.number ILIKE ${add(like)} OR cl.name ILIKE ${add(like)} OR c.service_name ILIKE ${add(like)})`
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

    if (req.query.expiring === "1") {
      where.push(
        `(c.status = 'active' AND c.end_date IS NOT NULL AND
          (c.end_date - (now() AT TIME ZONE 'Asia/Dushanbe')::date) <=
            COALESCE((SELECT value::int FROM settings WHERE key = 'contract_expiry_days'), 30))`
      );
    }

    const clientId = Number(req.query.clientId);
    if (req.query.clientId && Number.isInteger(clientId)) {
      where.push(`c.client_id = ${add(clientId)}`);
    }

    const dealId = Number(req.query.dealId);
    if (req.query.dealId && Number.isInteger(dealId)) {
      where.push(`c.deal_id = ${add(dealId)}`);
    }

    const managerId = Number(req.query.managerId);
    if (req.query.managerId && Number.isInteger(managerId)) {
      where.push(
        `EXISTS (SELECT 1 FROM deal_managers dm2
                 WHERE dm2.deal_id = c.deal_id AND dm2.user_id = ${add(managerId)})`
      );
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const count = await pool.query(
      `SELECT count(*)::int AS total
       FROM contracts c
       JOIN clients cl ON cl.id = c.client_id
       JOIN deals d ON d.id = c.deal_id ${whereSql}`,
      params
    );

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const rows = await pool.query(
      `${SELECT} ${whereSql} ORDER BY c.id DESC LIMIT ${add(limit)} OFFSET ${add(offset)}`,
      params
    );

    res.json({ contracts: rows.rows.map((row) => toDto(row, user)), total: count.rows[0].total });
  })
);

contractsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const row = await loadContract(id);
    if (!row || !canView(user, row)) {
      res.status(404).json({ message: "Договор не найден" });
      return;
    }

    const events = await pool.query(
      `SELECT id, created_at, user_name, action, from_status, to_status, comment
       FROM contract_events WHERE contract_id = $1 ORDER BY created_at DESC, id DESC`,
      [id]
    );

    res.json({
      contract: toDto(row, user),
      events: events.rows.map((e) => ({
        id: e.id,
        createdAt: e.created_at,
        userName: e.user_name,
        action: e.action,
        fromStatus: e.from_status,
        toStatus: e.to_status,
        comment: e.comment,
      })),
    });
  })
);

// Создание черновика договора из согласованной сделки.
contractsRouter.post(
  "/",
  requireRole("admin", "manager"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const dealId = Number(req.body?.dealId);
    if (!Number.isInteger(dealId) || dealId <= 0) {
      res.status(400).json({ message: "Укажите сделку" });
      return;
    }

    const dealResult = await pool.query(
      `SELECT d.id, d.client_id, d.service_id, d.service_name, d.billing_type, d.price, d.status,
              d.created_by, c.status AS client_status,
              to_char(d.start_date, 'YYYY-MM-DD') AS start_date,
              to_char(d.end_date, 'YYYY-MM-DD') AS end_date,
              COALESCE((SELECT json_agg(json_build_object('id', dm.user_id))
                        FROM deal_managers dm WHERE dm.deal_id = d.id), '[]'::json) AS managers
       FROM deals d JOIN clients c ON c.id = d.client_id
       WHERE d.id = $1`,
      [dealId]
    );
    const deal = dealResult.rows[0];

    const managers: { id: number }[] = deal?.managers ?? [];
    const mayAccess =
      deal &&
      (user.role === "admin" ||
        deal.created_by === user.id ||
        managers.some((m) => m.id === user.id));
    if (!mayAccess) {
      res.status(404).json({ message: "Сделка не найдена" });
      return;
    }
    if (deal.status !== "approved") {
      res.status(409).json({ message: "Договор можно создать только по согласованной сделке" });
      return;
    }
    if (deal.client_status === "archived") {
      res.status(409).json({ message: "Клиент находится в архиве" });
      return;
    }

    const monthly = deal.billing_type === "monthly";
    const billingDay = monthly ? Math.min(Number(deal.start_date.slice(8, 10)), 28) : null;

    const newId = await withTransaction(async (db) => {
      const number = await nextNumber(db, "contract");
      const inserted = await db.query(
        `INSERT INTO contracts
           (number, deal_id, client_id, service_id, service_name, billing_type, price,
            start_date, end_date, billing_day, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id`,
        [
          number,
          deal.id,
          deal.client_id,
          deal.service_id,
          deal.service_name,
          deal.billing_type,
          deal.price,
          deal.start_date,
          deal.end_date,
          billingDay,
          user.id,
        ]
      );
      const id: number = inserted.rows[0].id;
      await addEvent(db, id, user, "create", null, "draft");

      const created = await loadContract(id, db);
      await writeAudit(db, {
        user,
        action: "create",
        entityType: "contract",
        entityId: id,
        entityLabel: contractLabel(created),
        changes: diffFields({}, auditSnapshot(created), AUDIT_KEYS),
      });
      return id;
    }).catch((error: unknown) => {
      if (errorCode(error) === "23505") return null;
      throw error;
    });

    if (newId === null) {
      res.status(409).json({ message: "По этой сделке уже есть договор" });
      return;
    }

    res.status(201).json({ contract: toDto(await loadContract(newId), user) });
  })
);

// Изменение параметров черновика.
contractsRouter.patch(
  "/:id",
  requireRole("admin", "manager"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }

    const existing = await loadContract(id);
    if (!existing || !canView(user, existing)) {
      res.status(404).json({ message: "Договор не найден" });
      return;
    }
    if (!canManage(user, existing)) {
      res.status(403).json({ message: "Недостаточно прав" });
      return;
    }
    if (existing.status !== "draft") {
      res.status(409).json({ message: "Изменять можно только договор в статусе «Черновик»" });
      return;
    }

    const parsed = parseParams(req.body, existing);
    if ("error" in parsed) {
      res.status(400).json({ message: parsed.error });
      return;
    }

    const columns = Object.keys(parsed.data);
    const values = Object.values(parsed.data);
    const sets = columns.map((column, i) => `${column} = $${i + 1}`);
    sets.push("updated_at = now()");
    values.push(id);

    const saved = await withTransaction(async (db) => {
      const before = await loadContract(id, db, true);
      if (before.status !== "draft") return false;

      await db.query(`UPDATE contracts SET ${sets.join(", ")} WHERE id = $${values.length}`, values);
      const after = await loadContract(id, db);

      const changes = diffFields(auditSnapshot(before), auditSnapshot(after), AUDIT_KEYS);
      if (Object.keys(changes).length > 0) {
        await writeAudit(db, {
          user,
          action: "update",
          entityType: "contract",
          entityId: id,
          entityLabel: contractLabel(after),
          changes,
        });
      }
      return true;
    });

    if (!saved) {
      res.status(409).json({ message: "Изменять можно только договор в статусе «Черновик»" });
      return;
    }

    res.json({ contract: toDto(await loadContract(id), user) });
  })
);

// Переходы между статусами.
contractsRouter.post(
  "/:id/transition",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    const action = req.body?.action;
    const comment = typeof req.body?.comment === "string" ? req.body.comment.trim() : "";

    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    if (!ACTIONS.includes(action)) {
      res.status(400).json({ message: "Неизвестное действие" });
      return;
    }
    if (comment.length > 1000) {
      res.status(400).json({ message: "Комментарий не длиннее 1000 символов" });
      return;
    }

    type Outcome = { error: { status: number; message: string } } | { ok: true };

    const outcome = await withTransaction(async (db): Promise<Outcome> => {
      // Блокировка строки: два одновременных решения по одному договору не пройдут.
      const before = await loadContract(id, db, true);
      if (!before || !canView(user, before)) {
        return { error: { status: 404, message: "Договор не найден" } };
      }
      if (!allowedActions(user, before).includes(action)) {
        return {
          error: {
            status: 409,
            message: "Это действие недоступно: проверьте статус договора и свои права",
          },
        };
      }
      if ((action === "return" || action === "cancel") && !comment) {
        return { error: { status: 400, message: "Укажите причину" } };
      }

      if (action === "submit") {
        const check = parseParams({}, before);
        if ("error" in check) return { error: { status: 400, message: check.error } };
      }

      let toStatus: string;
      switch (action) {
        case "submit":
          toStatus = "pending";
          break;
        case "approve":
          toStatus = "active";
          break;
        case "return":
          toStatus = "draft";
          break;
        case "cancel":
          toStatus = "cancelled";
          break;
        case "complete":
          toStatus = "completed";
          break;
        default:
          toStatus = "archived";
      }

      if (action === "approve") {
        await db.query(
          `UPDATE contracts
           SET status = 'active', approved_at = now(), approved_by = $1, updated_at = now()
           WHERE id = $2`,
          [user.id, id]
        );
      } else {
        await db.query("UPDATE contracts SET status = $1, updated_at = now() WHERE id = $2", [
          toStatus,
          id,
        ]);
      }

      await addEvent(db, id, user, action, before.status, toStatus, comment);
        if (action === "approve") {
        // Разовое начисление (и текущие месячные) появляются сразу после утверждения.
        await generateChargesForContract(db, id);
      }

      const after = await loadContract(id, db);
      const changes = diffFields(auditSnapshot(before), auditSnapshot(after), ["status"]);
      if (comment) changes.decisionComment = { from: null, to: comment };

      await writeAudit(db, {
        user,
        action,
        entityType: "contract",
        entityId: id,
        entityLabel: contractLabel(after),
        changes,
      });
            const link = `/contracts/${id}`;
      const label = `Договор ${after.number}, ${after.client_name}`;
      if (action === "submit") {
        await notifyRoles(
          db,
          ["director"],
          {
            type: "contract_pending",
            title: "Договор ожидает согласования",
            body: label,
            link,
            entityType: "contract",
            entityId: id,
          },
          user.id
        );
      } else if (action === "approve" || action === "return" || action === "cancel") {
        const titles: Record<string, string> = {
          approve: "Договор утверждён",
          return: "Договор возвращён на доработку",
          cancel: "Договор отменён",
        };
        await notifyDealTeam(
          db,
          after.deal_id,
          {
            type: `contract_${action}`,
            title: titles[action],
            body: comment ? `${label}. ${comment}` : label,
            link,
            entityType: "contract",
            entityId: id,
          },
          user.id,
          [after.created_by]
        );
      }
      return { ok: true };
    });

    if ("error" in outcome) {
      res.status(outcome.error.status).json({ message: outcome.error.message });
      return;
    }

    res.json({ contract: toDto(await loadContract(id), user) });
  })
);