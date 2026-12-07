import { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { diffFields, writeAudit, type Db } from "../audit.js";
import { requireAuth, requirePasswordChanged, requireRole, type AuthUser } from "../auth.js";
import { asyncHandler } from "../http.js";
import { lockClient } from "../finance.js";
import { fromCents, toCents } from "../money.js";
import { money, parseDate, PRICE_PATTERN } from "../validation.js";

export const paymentsRouter = Router();
paymentsRouter.use(requireAuth, requirePasswordChanged);

const STATUSES = ["posted", "cancelled"];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const BASE = `
  SELECT p.id, p.client_id, cl.name AS client_name, p.contract_id, ct.number AS contract_number,
         p.charge_id, p.amount, to_char(p.paid_at, 'YYYY-MM-DD') AS paid_at,
         p.method_name, p.recipient, p.comment, p.status, p.cancel_reason,
         cu.full_name AS cancelled_by_name, p.cancelled_at,
         au.full_name AS created_by_name, p.created_at,
         COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id), 0) AS allocated
  FROM payments p
  JOIN clients cl ON cl.id = p.client_id
  LEFT JOIN contracts ct ON ct.id = p.contract_id
  LEFT JOIN users cu ON cu.id = p.cancelled_by
  LEFT JOIN users au ON au.id = p.created_by`;

function toDto(row: any, user: AuthUser) {
  const manage = user.role === "admin" || user.role === "accountant";
  const free = fromCents(toCents(row.amount) - toCents(row.allocated));
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.client_name,
    contractId: row.contract_id,
    contractNumber: row.contract_number,
    chargeId: row.charge_id,
    amount: row.amount,
    allocated: row.allocated,
    advance: row.status === "posted" ? free : "0.00",
    paidAt: row.paid_at,
    methodName: row.method_name,
    recipient: row.recipient,
    comment: row.comment,
    status: row.status,
    cancelReason: row.cancel_reason,
    cancelledByName: row.cancelled_by_name,
    cancelledAt: row.cancelled_at,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    canCancel: manage && row.status === "posted",
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

async function loadPayment(id: number, db: Db = pool) {
  const result = await db.query(`SELECT * FROM (${BASE}) t WHERE t.id = $1`, [id]);
  return result.rows[0];
}

// Начисления с остатком, от старых к новым (по сроку оплаты).
async function openCharges(db: Db, condition: string, value: number) {
  const result = await db.query(
    `SELECT ch.id,
            ch.amount - COALESCE((
              SELECT SUM(a.amount) FROM payment_allocations a
              JOIN payments p ON p.id = a.payment_id AND p.status = 'posted'
              WHERE a.charge_id = ch.id), 0) AS balance
     FROM charges ch
     WHERE ${condition} AND ch.status = 'active'
     ORDER BY ch.due_date, ch.id`,
    [value]
  );
  return result.rows.filter((r: { balance: string }) => toCents(r.balance) > 0n);
}

// Как оплата распределится по начислениям; остаток суммы это аванс.
async function planAllocation(
  db: Db,
  chargeId: number | null,
  contractId: number | null,
  amount: bigint
) {
  const rows =
    chargeId !== null
      ? await openCharges(db, "ch.id = $1", chargeId)
      : contractId !== null
        ? await openCharges(db, "ch.contract_id = $1", contractId)
        : [];

  const items: { chargeId: number; cents: bigint }[] = [];
  let left = amount;
  for (const row of rows) {
    if (left <= 0n) break;
    const balance = toCents(row.balance);
    const take = balance < left ? balance : left;
    items.push({ chargeId: row.id, cents: take });
    left -= take;
  }
  return { items, left };
}

const AUDIT_KEYS = [
  "clientName",
  "contractNumber",
  "amount",
  "paidAt",
  "methodName",
  "recipient",
  "comment",
  "allocated",
  "advance",
];

paymentsRouter.get(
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
      where.push(
        `(t.client_name ILIKE ${add(like)} OR t.contract_number ILIKE ${add(like)} OR t.recipient ILIKE ${add(like)})`
      );
    }

    const status = req.query.status;
    if (typeof status === "string" && status) {
      if (!STATUSES.includes(status)) {
        res.status(400).json({ message: "Некорректный статус" });
        return;
      }
      where.push(`t.status = ${add(status)}`);
    }

    for (const [param, column] of [
      ["clientId", "client_id"],
      ["contractId", "contract_id"],
      ["chargeId", "charge_id"],
    ] as const) {
      const value = Number(req.query[param]);
      if (req.query[param] && Number.isInteger(value)) {
        where.push(`t.${column} = ${add(value)}`);
      }
    }

    for (const [param, operator] of [
      ["dateFrom", ">="],
      ["dateTo", "<="],
    ] as const) {
      const value = typeof req.query[param] === "string" ? (req.query[param] as string) : "";
      if (value) {
        if (!DATE_PATTERN.test(value)) {
          res.status(400).json({ message: "Некорректная дата" });
          return;
        }
        where.push(`t.paid_at ${operator} ${add(value)}`);
      }
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

    const totals = await pool.query(
      `SELECT count(*)::int AS total,
              COALESCE(SUM(amount) FILTER (WHERE status = 'posted'), 0) AS amount
       FROM (${BASE}) t ${whereSql}`,
      params
    );

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const rows = await pool.query(
      `SELECT * FROM (${BASE}) t ${whereSql}
       ORDER BY t.paid_at DESC, t.id DESC LIMIT ${add(limit)} OFFSET ${add(offset)}`,
      params
    );

    res.json({
      payments: rows.rows.map((row) => toDto(row, user)),
      total: totals.rows[0].total,
      sum: totals.rows[0].amount,
    });
  })
);

paymentsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const row = await loadPayment(id);
    if (!row) {
      res.status(404).json({ message: "Оплата не найдена" });
      return;
    }

    const allocations = await pool.query(
      `SELECT a.id, a.amount, a.charge_id, ch.contract_id, ct.number AS contract_number,
              ch.kind, to_char(ch.period, 'YYYY-MM-DD') AS period
       FROM payment_allocations a
       JOIN charges ch ON ch.id = a.charge_id
       JOIN contracts ct ON ct.id = ch.contract_id
       WHERE a.payment_id = $1 ORDER BY a.id`,
      [id]
    );

    res.json({
      payment: toDto(row, user),
      allocations: allocations.rows.map((a) => ({
        id: a.id,
        amount: a.amount,
        chargeId: a.charge_id,
        contractId: a.contract_id,
        contractNumber: a.contract_number,
        kind: a.kind,
        period: a.period,
      })),
    });
  })
);

// Регистрация оплаты.
paymentsRouter.post(
  "/",
  requireRole("admin", "accountant"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const body = req.body ?? {};

    const rawAmount = String(body.amount ?? "").trim().replace(",", ".");
    if (!PRICE_PATTERN.test(rawAmount) || toCents(money(rawAmount)) <= 0n) {
      res.status(400).json({
        message: "Сумма: число больше нуля, не больше двух знаков после запятой",
      });
      return;
    }
    const amount = money(rawAmount);

    const paidAt = parseDate(body.paidAt, "Дата оплаты");
    if ("error" in paidAt) {
      res.status(400).json({ message: paidAt.error });
      return;
    }
    if (!paidAt.value) {
      res.status(400).json({ message: "Укажите дату оплаты" });
      return;
    }
    const today = await pool.query(
      "SELECT (now() AT TIME ZONE 'Asia/Dushanbe')::date::text AS today"
    );
    if (paidAt.value > today.rows[0].today) {
      res.status(400).json({ message: "Дата оплаты не может быть в будущем" });
      return;
    }

    const methodId = Number(body.methodId);
    const methodResult = Number.isInteger(methodId)
      ? await pool.query("SELECT id, name FROM payment_methods WHERE id = $1 AND is_active", [
          methodId,
        ])
      : { rows: [] };
    const method = methodResult.rows[0];
    if (!method) {
      res.status(400).json({ message: "Выберите способ оплаты" });
      return;
    }

    const recipient = typeof body.recipient === "string" ? body.recipient.trim() : "";
    const comment = typeof body.comment === "string" ? body.comment.trim() : "";
    if (recipient.length > 250 || comment.length > 1000) {
      res.status(400).json({ message: "Получатель или комментарий слишком длинные" });
      return;
    }

    // К чему относится оплата: начисление, договор или только клиент (аванс).
    let clientId: number;
    let contractId: number | null = null;
    let chargeId: number | null = null;

    if (body.chargeId) {
      const found = await pool.query(
        "SELECT id, client_id, contract_id, status FROM charges WHERE id = $1",
        [Number(body.chargeId)]
      );
      const charge = found.rows[0];
      if (!charge) {
        res.status(404).json({ message: "Начисление не найдено" });
        return;
      }
      if (charge.status !== "active") {
        res.status(409).json({ message: "Начисление отменено, оплату на него принять нельзя" });
        return;
      }
      clientId = charge.client_id;
      contractId = charge.contract_id;
      chargeId = charge.id;
    } else if (body.contractId) {
      const found = await pool.query("SELECT id, client_id, status FROM contracts WHERE id = $1", [
        Number(body.contractId),
      ]);
      const contract = found.rows[0];
      if (!contract) {
        res.status(404).json({ message: "Договор не найден" });
        return;
      }
      if (contract.status === "draft" || contract.status === "pending") {
        res.status(409).json({ message: "По этому договору ещё нет начислений" });
        return;
      }
      clientId = contract.client_id;
      contractId = contract.id;
    } else if (body.clientId) {
      const found = await pool.query("SELECT id FROM clients WHERE id = $1", [
        Number(body.clientId),
      ]);
      if (found.rows.length === 0) {
        res.status(404).json({ message: "Клиент не найден" });
        return;
      }
      clientId = found.rows[0].id;
    } else {
      res.status(400).json({ message: "Укажите начисление, договор или клиента" });
      return;
    }

    const newId = await withTransaction(async (db) => {
      await lockClient(db, clientId);

      const plan = await planAllocation(db, chargeId, contractId, toCents(amount));

      const inserted = await db.query(
        `INSERT INTO payments
           (client_id, contract_id, charge_id, amount, paid_at, method_id, method_name,
            recipient, comment, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          clientId,
          contractId,
          chargeId,
          amount,
          paidAt.value,
          method.id,
          method.name,
          recipient,
          comment,
          user.id,
        ]
      );
      const id: number = inserted.rows[0].id;

      for (const item of plan.items) {
        await db.query(
          "INSERT INTO payment_allocations (payment_id, charge_id, amount) VALUES ($1, $2, $3)",
          [id, item.chargeId, fromCents(item.cents)]
        );
      }

      const created = await loadPayment(id, db);
      await writeAudit(db, {
        user,
        action: "create",
        entityType: "payment",
        entityId: id,
        entityLabel: `Оплата №${id}: ${created.client_name}, ${amount} TJS`,
        changes: diffFields(
          {},
          {
            clientName: created.client_name,
            contractNumber: created.contract_number,
            amount,
            paidAt: created.paid_at,
            methodName: created.method_name,
            recipient,
            comment,
            allocated: created.allocated,
            advance: fromCents(plan.left),
          },
          AUDIT_KEYS
        ),
      });
      return id;
    });

    res.status(201).json({ payment: toDto(await loadPayment(newId), user) });
  })
);

// Отмена оплаты с обязательной причиной. Запись остаётся в истории.
paymentsRouter.post(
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
      const base = await db.query("SELECT client_id FROM payments WHERE id = $1", [id]);
      if (base.rows.length === 0) {
        return { error: { status: 404, message: "Оплата не найдена" } };
      }
      await lockClient(db, base.rows[0].client_id);
      await db.query("SELECT id FROM payments WHERE id = $1 FOR UPDATE", [id]);

      const before = await loadPayment(id, db);
      if (before.status === "cancelled") {
        return { error: { status: 409, message: "Оплата уже отменена" } };
      }

      await db.query(
        `UPDATE payments
         SET status = 'cancelled', cancel_reason = $1, cancelled_by = $2, cancelled_at = now()
         WHERE id = $3`,
        [reason, user.id, id]
      );

      await writeAudit(db, {
        user,
        action: "cancel",
        entityType: "payment",
        entityId: id,
        entityLabel: `Оплата №${id}: ${before.client_name}, ${before.amount} TJS`,
        changes: {
          status: { from: "posted", to: "cancelled" },
          decisionComment: { from: null, to: reason },
        },
      });
      return { ok: true };
    });

    if ("error" in outcome) {
      res.status(outcome.error.status).json({ message: outcome.error.message });
      return;
    }
    res.json({ payment: toDto(await loadPayment(id), user) });
  })
);