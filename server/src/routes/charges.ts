import { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { diffFields, writeAudit } from "../audit.js";
import { requireAuth, requirePasswordChanged, requireRole, type AuthUser } from "../auth.js";
import { asyncHandler } from "../http.js";
import { applyAdvanceToCharge, lockClient } from "../finance.js";
import { toCents } from "../money.js";
import { createInvoiceForCharge } from "../billingDocs.js";

export const chargesRouter = Router();
chargesRouter.use(requireAuth, requirePasswordChanged);

const STATES = ["unpaid", "partial", "overdue", "paid", "cancelled"];
const TODAY = "(now() AT TIME ZONE 'Asia/Dushanbe')::date";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

// Остаток считается из распределений оплат (отменённые оплаты не учитываются).
// Просрочка: остаток больше нуля и срок оплаты прошёл (со следующего дня по времени Душанбе).
export const BASE = `
  SELECT ch.id, ch.contract_id, ct.number AS contract_number, ct.service_name,
         ch.client_id, cl.name AS client_name, ch.kind,
         to_char(ch.period, 'YYYY-MM-DD') AS period,
         to_char(ch.charge_date, 'YYYY-MM-DD') AS charge_date,
         to_char(ch.due_date, 'YYYY-MM-DD') AS due_date,
         ch.amount, COALESCE(pay.paid, 0) AS paid, ch.amount - COALESCE(pay.paid, 0) AS balance,
         ch.status, ch.cancel_reason, ch.source, ch.created_at,
         CASE
           WHEN ch.status = 'cancelled' THEN 'cancelled'
           WHEN ch.amount - COALESCE(pay.paid, 0) <= 0 THEN 'paid'
           WHEN ${TODAY} > ch.due_date THEN 'overdue'
           WHEN COALESCE(pay.paid, 0) > 0 THEN 'partial'
           ELSE 'unpaid'
         END AS state,
         CASE
           WHEN ch.status = 'active' AND ch.amount - COALESCE(pay.paid, 0) > 0 AND ${TODAY} > ch.due_date
           THEN ${TODAY} - ch.due_date
           ELSE 0
         END AS days_overdue
  FROM charges ch
  JOIN contracts ct ON ct.id = ch.contract_id
  JOIN clients cl ON cl.id = ch.client_id
  LEFT JOIN LATERAL (
    SELECT SUM(a.amount) AS paid
    FROM payment_allocations a
    JOIN payments p ON p.id = a.payment_id AND p.status = 'posted'
    WHERE a.charge_id = ch.id
  ) pay ON TRUE`;

function toDto(row: any, user: AuthUser) {
  const manage = user.role === "admin" || user.role === "accountant";
  return {
    id: row.id,
    contractId: row.contract_id,
    contractNumber: row.contract_number,
    serviceName: row.service_name,
    clientId: row.client_id,
    clientName: row.client_name,
    kind: row.kind,
    period: row.period,
    chargeDate: row.charge_date,
    dueDate: row.due_date,
    amount: row.amount,
    paid: row.paid,
    balance: row.balance,
    state: row.state,
    daysOverdue: row.days_overdue,
    cancelReason: row.cancel_reason,
    source: row.source,
    createdAt: row.created_at,
    canCancel: manage && row.status === "active" && toCents(row.paid) === 0n,
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null
    ? (error as { code?: string }).code
    : undefined;
}

function auditSnapshot(row: any): Record<string, unknown> {
  return {
    contractNumber: row.contract_number,
    period: row.period,
    chargeDate: row.charge_date,
    dueDate: row.due_date,
    amount: row.amount,
    status: row.status,
  };
}

const AUDIT_KEYS = ["contractNumber", "period", "chargeDate", "dueDate", "amount", "status"];

async function loadCharge(id: number, db: { query: Function } = pool) {
  const result = await db.query(`SELECT * FROM (${BASE}) t WHERE t.id = $1`, [id]);
  return result.rows[0];
}

chargesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q) {
      const like = `%${escapeLike(q)}%`;
      where.push(`(t.client_name ILIKE ${add(like)} OR t.contract_number ILIKE ${add(like)})`);
    }

    const state = req.query.state;
    if (typeof state === "string" && state) {
      if (!STATES.includes(state)) {
        res.status(400).json({ message: "Некорректный статус" });
        return;
      }
      where.push(`t.state = ${add(state)}`);
    }

    const contractId = Number(req.query.contractId);
    if (req.query.contractId && Number.isInteger(contractId)) {
      where.push(`t.contract_id = ${add(contractId)}`);
    }

    const clientId = Number(req.query.clientId);
    if (req.query.clientId && Number.isInteger(clientId)) {
      where.push(`t.client_id = ${add(clientId)}`);
    }

    const period = typeof req.query.period === "string" ? req.query.period : "";
    if (period) {
      if (!PERIOD_PATTERN.test(period)) {
        res.status(400).json({ message: "Период: ГГГГ-ММ" });
        return;
      }
      where.push(`substr(t.period, 1, 7) = ${add(period)}`);
    }

    for (const [param, operator] of [
      ["dueFrom", ">="],
      ["dueTo", "<="],
    ] as const) {
      const value = typeof req.query[param] === "string" ? (req.query[param] as string) : "";
      if (value) {
        if (!DATE_PATTERN.test(value)) {
          res.status(400).json({ message: "Некорректная дата" });
          return;
        }
        where.push(`t.due_date ${operator} ${add(value)}`);
      }
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

    const totals = await pool.query(
      `SELECT count(*)::int AS total,
              COALESCE(SUM(amount) FILTER (WHERE status = 'active'), 0) AS amount,
              COALESCE(SUM(paid) FILTER (WHERE status = 'active'), 0) AS paid,
              COALESCE(SUM(balance) FILTER (WHERE status = 'active'), 0) AS balance
       FROM (${BASE}) t ${whereSql}`,
      params
    );

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const rows = await pool.query(
      `SELECT * FROM (${BASE}) t ${whereSql}
       ORDER BY t.charge_date DESC, t.id DESC LIMIT ${add(limit)} OFFSET ${add(offset)}`,
      params
    );

    const sums = totals.rows[0];
    res.json({
      charges: rows.rows.map((row) => toDto(row, user)),
      total: sums.total,
      sums: { amount: sums.amount, paid: sums.paid, balance: sums.balance },
    });
  })
);

chargesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const row = await loadCharge(id);
    if (!row) {
      res.status(404).json({ message: "Начисление не найдено" });
      return;
    }

    const allocations = await pool.query(
      `SELECT a.id, a.amount, p.id AS payment_id, to_char(p.paid_at, 'YYYY-MM-DD') AS paid_at,
              p.method_name, p.status, p.comment
       FROM payment_allocations a
       JOIN payments p ON p.id = a.payment_id
       WHERE a.charge_id = $1 ORDER BY a.id`,
      [id]
    );

    res.json({
      charge: toDto(row, user),
      allocations: allocations.rows.map((a) => ({
        id: a.id,
        amount: a.amount,
        paymentId: a.payment_id,
        paidAt: a.paid_at,
        methodName: a.method_name,
        status: a.status,
        comment: a.comment,
      })),
    });
  })
);

// Ручное создание начисления (например, за период, пропущенный до утверждения договора).
chargesRouter.post(
  "/",
  requireRole("admin", "accountant"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const contractId = Number(req.body?.contractId);
    if (!Number.isInteger(contractId) || contractId <= 0) {
      res.status(400).json({ message: "Выберите договор" });
      return;
    }

    const contractResult = await pool.query(
      `SELECT c.id, c.number, c.client_id, c.status, c.billing_type, c.price,
              to_char(c.start_date, 'YYYY-MM') AS start_month,
              to_char(c.end_date, 'YYYY-MM') AS end_month
       FROM contracts c WHERE c.id = $1`,
      [contractId]
    );
    const contract = contractResult.rows[0];
    if (!contract) {
      res.status(404).json({ message: "Договор не найден" });
      return;
    }
    if (contract.status !== "active") {
      res.status(409).json({ message: "Начисления создаются только по активному договору" });
      return;
    }
    if (toCents(contract.price) <= 0n) {
      res.status(409).json({ message: "У договора нулевая цена, начислять нечего" });
      return;
    }

    const monthly = contract.billing_type === "monthly";
    let period = "";
    if (monthly) {
      period = typeof req.body?.period === "string" ? req.body.period : "";
      if (!PERIOD_PATTERN.test(period)) {
        res.status(400).json({ message: "Укажите расчётный месяц" });
        return;
      }
      if (period < contract.start_month || (contract.end_month && period > contract.end_month)) {
        res.status(400).json({ message: "Месяц находится вне срока действия договора" });
        return;
      }
    }

    const newId = await withTransaction(async (db) => {
      await lockClient(db, contract.client_id);

      const existing = await db.query(
        monthly
          ? "SELECT 1 FROM charges WHERE contract_id = $1 AND status = 'active' AND period = $2::date"
          : "SELECT 1 FROM charges WHERE contract_id = $1 AND status = 'active'",
        monthly ? [contractId, `${period}-01`] : [contractId]
      );
      if (existing.rows.length > 0) return null;

      const inserted = monthly
        ? await db.query(
            `INSERT INTO charges (contract_id, client_id, kind, period, charge_date, due_date, amount, source, created_by)
             SELECT c.id, c.client_id, 'monthly', $2::date,
                    $2::date + (c.billing_day - 1),
                    $2::date + (c.billing_day - 1) + c.payment_term_days,
                    c.price, 'manual', $3
             FROM contracts c WHERE c.id = $1
             RETURNING id`,
            [contractId, `${period}-01`, user.id]
          )
        : await db.query(
            `INSERT INTO charges (contract_id, client_id, kind, period, charge_date, due_date, amount, source, created_by)
             SELECT c.id, c.client_id, 'one_time',
                    date_trunc('month', ${TODAY}::timestamp)::date,
                    ${TODAY}, ${TODAY} + c.payment_term_days,
                    c.price, 'manual', $2
             FROM contracts c WHERE c.id = $1
             RETURNING id`,
            [contractId, user.id]
          );

      const id: number = inserted.rows[0].id;
      await applyAdvanceToCharge(db, id);

      const created = await loadCharge(id, db);
      await writeAudit(db, {
        user,
        action: "create",
        entityType: "charge",
        entityId: id,
        entityLabel: `Начисление №${id}: договор ${created.contract_number}, ${created.client_name}`,
        changes: diffFields({}, auditSnapshot(created), AUDIT_KEYS.filter((k) => k !== "status")),
      });
      return id;
    }).catch((error: unknown) => {
      if (errorCode(error) === "23505") return null;
      throw error;
    });

    if (newId === null) {
      res.status(409).json({ message: "Начисление за этот период по договору уже есть" });
      return;
    }

    res.status(201).json({ charge: toDto(await loadCharge(newId), user) });
  })
);

// Отмена начисления с обязательной причиной. Запись остаётся в истории.
chargesRouter.post(
  "/:id/cancel",
  requireRole("admin", "accountant"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";

    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    if (!reason) {
      res.status(400).json({ message: "Укажите причину отмены" });
      return;
    }
    if (reason.length > 1000) {
      res.status(400).json({ message: "Причина не длиннее 1000 символов" });
      return;
    }

    type Outcome = { error: { status: number; message: string } } | { ok: true };

    const outcome = await withTransaction(async (db): Promise<Outcome> => {
      const base = await db.query("SELECT client_id FROM charges WHERE id = $1", [id]);
      if (base.rows.length === 0) {
        return { error: { status: 404, message: "Начисление не найдено" } };
      }
      await lockClient(db, base.rows[0].client_id);
      await db.query("SELECT id FROM charges WHERE id = $1 FOR UPDATE", [id]);

      const before = await loadCharge(id, db);
      if (before.status === "cancelled") {
        return { error: { status: 409, message: "Начисление уже отменено" } };
      }
      if (toCents(before.paid) > 0n) {
        return {
          error: {
            status: 409,
            message: "По начислению есть оплаты. Сначала отмените их, затем начисление",
          },
        };
      }

      await db.query(
        `UPDATE charges
         SET status = 'cancelled', cancel_reason = $1, cancelled_by = $2, cancelled_at = now()
         WHERE id = $3`,
        [reason, user.id, id]
      );

      const after = await loadCharge(id, db);
      const changes = diffFields(auditSnapshot(before), auditSnapshot(after), ["status"]);
      changes.decisionComment = { from: null, to: reason };

      await writeAudit(db, {
        user,
        action: "cancel",
        entityType: "charge",
        entityId: id,
        entityLabel: `Начисление №${id}: договор ${after.contract_number}, ${after.client_name}`,
        changes,
      });
      return { ok: true };
    });

    if ("error" in outcome) {
      res.status(outcome.error.status).json({ message: outcome.error.message });
      return;
    }
    res.json({ charge: toDto(await loadCharge(id), user) });
  })
);